/**
 * Midnight providers wiring.
 *
 * Assembles the set of providers the Midnight.js SDK needs to deploy a contract
 * and submit circuit calls: private-state storage, public ledger reads (indexer),
 * the ZK config (proving/verifying keys) and the proof server.
 *
 * Adapted from the working age-gate onchain providers helper in this repo.
 */

import { type MidnightProviders } from '@midnight-ntwrk/midnight-js-types';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';

import { type AuthorizationCircuits } from '../contracts/compiled-contract.js';
import { type AuthorizationPrivateState } from '../contracts/witnesses.js';
import { type MidnightWalletProvider } from './midnight-wallet.js';

export type AuthorizationProviders = MidnightProviders<
  AuthorizationCircuits,
  string,
  AuthorizationPrivateState
>;

export interface ProviderEndpoints {
  indexer: string;
  indexerWS: string;
  proofServer: string;
}

export function buildProviders(
  wallet: MidnightWalletProvider,
  zkConfigPath: string,
  config: ProviderEndpoints,
): AuthorizationProviders {
  const zkConfigProvider = new NodeZkConfigProvider<AuthorizationCircuits>(zkConfigPath);

  return {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: `authorization-${Date.now()}`,
      privateStoragePasswordProvider: () => 'Authorization-Local-Password',
      accountId: wallet.getCoinPublicKey(),
    }),
    publicDataProvider: indexerPublicDataProvider(config.indexer, config.indexerWS),
    zkConfigProvider,
    proofProvider: httpClientProofProvider(config.proofServer, zkConfigProvider),
    walletProvider: wallet,
    midnightProvider: wallet,
  };
}
