/**
 * Compiled-contract bindings for the authorization-check Compact contract.
 *
 * Re-exports the generated contract module plus the witness implementations,
 * wired together into a CompiledContract the Midnight.js SDK can deploy/call.
 *
 * Run `npm run compact` first to generate `./managed/authorization_check`.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CompiledContract } from '@midnight-ntwrk/compact-js';
// eslint-disable-next-line import/no-unresolved -- generated at compile time
import { Contract } from './managed/authorization_check/contract/index.js';
import { witnesses } from './witnesses.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export const zkConfigPath = path.resolve(currentDir, 'managed', 'authorization_check');

export const CompiledAuthorizationContract = CompiledContract.make(
  'AuthorizationCheckContract',
  Contract,
).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(zkConfigPath),
);

export type AuthorizationCircuits = 'recordAuthorizationCheck';
