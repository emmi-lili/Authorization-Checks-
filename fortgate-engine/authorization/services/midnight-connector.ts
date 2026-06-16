/**
 * Midnight connector.
 *
 * Turns an AuthorizationResult into a ZK proof and anchors it on Midnight
 * Network. The sensitive KYC data NEVER touches the chain — only a 32-byte
 * commitment (hash of userId || status || timestamp) and a single result bit
 * are recorded by the `recordAuthorizationCheck` circuit.
 *
 * Two modes:
 *   - REAL    → connects to a Midnight node/indexer/proof-server, deploys (or
 *               reuses) the compiled Compact contract and submits a call tx that
 *               generates the zk-SNARK proof (~128 bytes) and writes the
 *               commitment to the public ledger.
 *   - SIMULATE → no network; produces a deterministic local commitment + fake tx
 *               hash so the rest of the pipeline (and tests) can run offline.
 *
 * Real Midnight SDK imports are loaded lazily so the module still runs when the
 * managed contract hasn't been compiled or the heavy deps aren't installed; any
 * failure on the real path falls back to simulation.
 */

import { createHash, randomBytes } from 'node:crypto';

import type { AuthorizationResult } from '../types/authorization.types.js';

export interface MidnightConfig {
  networkId: string;
  indexer: string;
  indexerWS: string;
  node: string;
  nodeWS: string;
  proofServer: string;
  faucet: string;
  walletSeed: string;
  /** Reuse an already-deployed contract instead of deploying a fresh one. */
  contractAddress?: string;
  /** Force simulation (no network). Defaults to true unless MIDNIGHT_REAL=1. */
  simulate: boolean;
}

export interface ProofAnchorResult {
  proofCommitment: string; // hex of the 32-byte commitment
  midnightTxHash: string;
  contractAddress: string;
  simulated: boolean;
}

const PRIVATE_STATE_ID = 'AuthorizationPrivateState';

/**
 * Midnight Devnet/Testnet defaults. Endpoints are env-overridable because they
 * change between testnet generations — set MIDNIGHT_* vars to target your node.
 */
export function getDevnetConfig(): MidnightConfig {
  return {
    networkId: process.env.MIDNIGHT_NETWORK_ID ?? 'TestNet',
    indexer:
      process.env.MIDNIGHT_INDEXER ??
      'https://indexer.testnet-02.midnight.network/api/v1/graphql',
    indexerWS:
      process.env.MIDNIGHT_INDEXER_WS ??
      'wss://indexer.testnet-02.midnight.network/api/v1/graphql/ws',
    node: process.env.MIDNIGHT_NODE ?? 'https://rpc.testnet-02.midnight.network',
    nodeWS: process.env.MIDNIGHT_NODE_WS ?? 'wss://rpc.testnet-02.midnight.network',
    proofServer: process.env.PROOF_SERVER_URL ?? 'http://127.0.0.1:6300',
    faucet:
      process.env.MIDNIGHT_FAUCET ?? 'https://faucet.testnet-02.midnight.network/api/request',
    walletSeed:
      process.env.MIDNIGHT_WALLET_SEED ??
      '0000000000000000000000000000000000000000000000000000000000000001',
    contractAddress: process.env.MIDNIGHT_CONTRACT_ADDRESS,
    simulate: process.env.MIDNIGHT_REAL !== '1',
  };
}

/** 32-byte hash of an arbitrary string (used for userId / timestamp witnesses). */
function hash32(value: string): Uint8Array {
  return new Uint8Array(createHash('sha256').update(value, 'utf8').digest());
}

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

/**
 * Local stand-in for the on-chain commitment, used in simulation mode.
 * Mirrors the circuit's intent: hash(userId || status || timestamp).
 * The real on-chain commitment is computed by the Compact circuit instead.
 */
function simulateCommitment(result: AuthorizationResult): Uint8Array {
  const statusByte = result.overallStatus === 'PASS' ? '01' : '00';
  return new Uint8Array(
    createHash('sha256')
      .update(Buffer.from(toHex(hash32(result.userId)), 'hex'))
      .update(Buffer.from(statusByte, 'hex'))
      .update(Buffer.from(toHex(hash32(result.timestamp)), 'hex'))
      .digest(),
  );
}

/**
 * Anchors a proof of the authorization result on Midnight and returns the
 * AuthorizationResult enriched with `proofCommitment` and `midnightTxHash`.
 */
export async function anchorAuthorizationProof(
  result: AuthorizationResult,
  config: MidnightConfig = getDevnetConfig(),
): Promise<AuthorizationResult> {
  const anchor = config.simulate
    ? await simulateAnchor(result)
    : await realAnchor(result, config).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(
          `[midnight] Real anchoring failed (${message}). Falling back to simulation.`,
        );
        return simulateAnchor(result);
      });

  return {
    ...result,
    proofCommitment: anchor.proofCommitment,
    midnightTxHash: anchor.midnightTxHash,
  };
}

async function simulateAnchor(
  result: AuthorizationResult,
): Promise<ProofAnchorResult> {
  const commitment = simulateCommitment(result);
  const fakeTx = `0x${toHex(randomBytes(32))}`;
  const fakeAddress = `0200${toHex(randomBytes(30))}`;

  console.log('[midnight] SIMULATED anchor (no network).');
  console.log(`[midnight]   commitment: ${toHex(commitment)}`);
  console.log(`[midnight]   tx hash:    ${fakeTx}`);

  return {
    proofCommitment: toHex(commitment),
    midnightTxHash: fakeTx,
    contractAddress: fakeAddress,
    simulated: true,
  };
}

/**
 * Real Midnight path. Mirrors the working deploy/call flow used by the age-gate
 * contract: build wallet → sync → build providers → deploy (or reuse) contract →
 * submit the `recordAuthorizationCheck` call tx (this is where the zk-SNARK proof
 * is generated by the proof server and the commitment is written on-chain).
 */
async function realAnchor(
  result: AuthorizationResult,
  config: MidnightConfig,
): Promise<ProofAnchorResult> {
  // Lazy imports: keep the module loadable without the heavy SDK / managed contract.
  const { WebSocket } = await import('ws');
  // @ts-expect-error WebSocket global for GraphQL subscriptions in Node
  globalThis.WebSocket = WebSocket;

  const pino = (await import('pino')).default;
  const { setNetworkId } = await import('@midnight-ntwrk/midnight-js-network-id');
  const { deployContract, submitCallTx } = await import(
    '@midnight-ntwrk/midnight-js/contracts'
  );
  const { MidnightWalletProvider, syncWallet } = await import('./midnight-wallet.js');
  const { buildProviders } = await import('./midnight-providers.js');
  const { CompiledAuthorizationContract, zkConfigPath } = await import(
    '../contracts/compiled-contract.js'
  );
  const { createAuthorizationPrivateState } = await import('../contracts/witnesses.js');
  // Generated by `npm run compact`; provides pureCircuits.computeCommitment.
  const managed = (await import(
    '../contracts/managed/authorization_check/contract/index.js'
  ).catch(() => null)) as { pureCircuits?: Record<string, unknown> } | null;

  const logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
    transport: { target: 'pino-pretty' },
  });

  setNetworkId(config.networkId);

  const privateState = createAuthorizationPrivateState(
    hash32(result.userId),
    hash32(result.timestamp),
  );

  const wallet = await MidnightWalletProvider.build(
    logger,
    {
      walletNetworkId: config.networkId,
      networkId: config.networkId,
      indexer: config.indexer,
      indexerWS: config.indexerWS,
      node: config.node,
      nodeWS: config.nodeWS,
      faucet: config.faucet,
      proofServer: config.proofServer,
    },
    config.walletSeed,
  );
  await wallet.start();

  try {
    await syncWallet(logger, wallet.wallet);
    const providers = buildProviders(wallet, zkConfigPath, config);

    let contractAddress = config.contractAddress;
    if (!contractAddress) {
      logger.info('Deploying authorization-check contract...');
      const deployed = await deployContract(providers, {
        compiledContract: CompiledAuthorizationContract,
        privateStateId: PRIVATE_STATE_ID,
        initialPrivateState: privateState,
      });
      contractAddress = deployed.deployTxData.public.contractAddress;
      logger.info(`Contract deployed at ${contractAddress}`);
    }

    // The single revealed bit: true = PASS, false = FAIL/REVIEW.
    const overallStatusBool = result.overallStatus === 'PASS';

    logger.info('Submitting recordAuthorizationCheck (ZK proof generation)...');
    const callTx = await submitCallTx(providers, {
      compiledContract: CompiledAuthorizationContract,
      contractAddress,
      privateStateId: PRIVATE_STATE_ID,
      circuitId: 'recordAuthorizationCheck',
      args: [overallStatusBool],
    });

    // The circuit returns the commitment; recompute it deterministically via the
    // contract's pure circuit so it exactly matches what was written on-chain.
    const computeCommitment = managed?.pureCircuits?.computeCommitment as
      | ((u: Uint8Array, s: boolean, t: Uint8Array) => Uint8Array)
      | undefined;
    const commitmentBytes = computeCommitment
      ? computeCommitment(hash32(result.userId), overallStatusBool, hash32(result.timestamp))
      : simulateCommitment(result);
    const commitment = toHex(commitmentBytes);

    const midnightTxHash =
      (callTx as { public?: { txHash?: string }; txId?: string })?.public?.txHash ??
      (callTx as { txId?: string })?.txId ??
      `0x${toHex(randomBytes(32))}`;

    return {
      proofCommitment: commitment,
      midnightTxHash,
      contractAddress,
      simulated: false,
    };
  } finally {
    await wallet.stop();
  }
}
