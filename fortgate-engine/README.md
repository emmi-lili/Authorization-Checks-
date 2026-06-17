# Fortgate ID — Authorization Checks Module

Authorization Checks module for the **FortgateId Engine**. It receives KYC user
data and runs three compliance checks:

1. **OFAC screening** — fuzzy name match against a sanctions list.
2. **Black / gray list** — exact match on document number and full name.
3. **PEP** — Politically Exposed Person name match.

The lists and user data are **mocked**. What is **real** is the Midnight Network
integration: the aggregated result is turned into a **ZK proof** and anchored on
Midnight (Devnet/Testnet).

> Privacy model: sensitive KYC data **never** goes on-chain. Only a 32-byte
> commitment `hash(userId || status || timestamp)` plus a single result bit
> (PASS / not-PASS) are written to the public ledger by the Compact circuit.

## Structure

```
fortgate-engine/
  authorization/
    mock-data/
      ofac-list.json          # 14 fictional OFAC entries
      pep-list.json           # 13 fictional PEP entries
      blacklist.json          # 10 blacklist + 5 graylist entries
    types/
      authorization.types.ts  # all TypeScript types
    services/
      authorization-checker.ts # the 3 checks vs mock data
      midnight-connector.ts    # connects to Midnight + anchors the proof
      midnight-wallet.ts       # wallet provider (seed-based)
      midnight-providers.ts    # Midnight.js provider wiring
    contracts/
      authorization_check.compact  # Compact contract → generates the ZK proof
      witnesses.ts                 # private witness implementations
      compiled-contract.ts         # compiled-contract bindings
    index.ts                  # entry point orchestrating the flow
```

## Install

```bash
npm install
```

## Run (simulated chain — default, no network needed)

```bash
npm start
# or pass a custom user:
npm start -- '{"userId":"kyc-1","fullName":"Ivan Petrov Volkov","nationality":"RU","idNumber":"X1","birthDate":"1980-01-01"}'
```

The sample above matches the OFAC list, so `overallStatus` will be `FAIL`.

## Demo web (UI paso a paso)

Front-end de demostración que muestra el flujo KYC en vivo: revisa OFAC → lista
negra/gris → PEP → ancla la prueba ZK en Midnight, y muestra el veredicto final
(APROBADO / RECHAZADO / REVISIÓN). Usa los mismos servicios del motor.

```bash
npm run web                      # http://localhost:4000 (anclaje simulado)
MIDNIGHT_REAL=1 npm run web      # anclaje real en Midnight
```

Incluye identidades de ejemplo (botones) que disparan cada resultado: cliente
legítimo, coincidencia OFAC, lista negra, PEP y lista gris.

## Run against a real Midnight node

You need a running [proof server](https://docs.midnight.network/) and access to
a Midnight node + indexer, plus a funded wallet seed.

```bash
# 1. Compile the Compact contract (generates authorization/contracts/managed/)
npm run compact

# 2. Point at your node and provide a funded seed
export MIDNIGHT_REAL=1
export PROOF_SERVER_URL=http://127.0.0.1:6300
export MIDNIGHT_NODE=https://rpc.testnet-02.midnight.network
export MIDNIGHT_INDEXER=https://indexer.testnet-02.midnight.network/api/v1/graphql
export MIDNIGHT_WALLET_SEED=<your-64-hex-seed>
# optional: reuse an existing deployment
# export MIDNIGHT_CONTRACT_ADDRESS=0200...

npm start
```

If the real path fails (network down, contract not compiled, deps missing) the
connector automatically falls back to simulation so the pipeline still completes.

> Endpoint defaults target Testnet-02 and are overridable via `MIDNIGHT_*`
> environment variables — adjust them to your target Midnight network generation.

## Decision logic

| Condition | overallStatus |
|---|---|
| OFAC `FAIL` (score > 70) or blacklisted | `FAIL` |
| OFAC `REVIEW` (40–70), graylisted, or PEP | `REVIEW` |
| otherwise | `PASS` |
