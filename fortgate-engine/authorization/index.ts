/**
 * Fortgate ID — Authorization Checks entry point.
 *
 * Orchestrates the full flow:
 *   1. Receive KYC user input (mocked here / from CLI args).
 *   2. Run the three checks (OFAC / black-gray list / PEP) against local mock data.
 *   3. Anchor a ZK proof of the result on Midnight Network (simulated by default,
 *      real if MIDNIGHT_REAL=1). Only the commitment + result bit go on-chain.
 *   4. Print the enriched AuthorizationResult.
 *
 * Run:
 *   npm start                      # uses a built-in sample user (simulated chain)
 *   npm start -- '<userJson>'      # pass a UserInput as a JSON string
 *   MIDNIGHT_REAL=1 npm start      # anchor against a real Midnight node
 */

import { runAuthorizationChecks } from './services/authorization-checker.js';
import { anchorAuthorizationProof, getDevnetConfig } from './services/midnight-connector.js';
import type { AuthorizationResult, UserInput } from './types/authorization.types.js';

const SAMPLE_USER: UserInput = {
  userId: 'kyc-7f3a9c12',
  fullName: 'Jane Aroha Mitchell',
  nationality: 'NZ',
  idNumber: 'LL553311Z',
  birthDate: '1991-04-22',
};

function parseUserFromArgs(): UserInput {
  const arg = process.argv[2];
  if (!arg) {
    return SAMPLE_USER;
  }
  try {
    const parsed = JSON.parse(arg) as Partial<UserInput>;
    const required: (keyof UserInput)[] = [
      'userId',
      'fullName',
      'nationality',
      'idNumber',
      'birthDate',
    ];
    for (const key of required) {
      if (typeof parsed[key] !== 'string') {
        throw new Error(`missing/invalid field: ${key}`);
      }
    }
    return parsed as UserInput;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid UserInput JSON argument: ${message}`);
  }
}

function printResult(result: AuthorizationResult): void {
  console.log('\n══════════════════════════════════════════════════════════');
  console.log('  Fortgate ID — Authorization Result');
  console.log('══════════════════════════════════════════════════════════');
  console.log(`  userId:        ${result.userId}`);
  console.log(`  timestamp:     ${result.timestamp}`);
  console.log(`  overallStatus: ${result.overallStatus}`);
  console.log('  ----------------------------------------------------------');
  console.log(
    `  OFAC:      ${result.ofac.status} (score ${result.ofac.matchScore})` +
      (result.ofac.matchedEntry ? ` → ${result.ofac.matchedEntry}` : ''),
  );
  console.log(
    `  ListCheck: blacklist=${result.listCheck.blacklisted} graylist=${result.listCheck.graylisted}` +
      (result.listCheck.matchedEntry ? ` → ${result.listCheck.matchedEntry}` : ''),
  );
  console.log(
    `  PEP:       isPEP=${result.pep.isPEP}` +
      (result.pep.riskLevel ? ` risk=${result.pep.riskLevel}` : '') +
      (result.pep.matchedEntry ? ` → ${result.pep.matchedEntry}` : ''),
  );
  console.log('  ----------------------------------------------------------');
  console.log(`  proofCommitment: ${result.proofCommitment ?? '(none)'}`);
  console.log(`  midnightTxHash:  ${result.midnightTxHash ?? '(none)'}`);
  console.log('══════════════════════════════════════════════════════════\n');
}

async function main(): Promise<void> {
  const user = parseUserFromArgs();
  const config = getDevnetConfig();

  console.log('[1/2] Running authorization checks against mock lists...');
  const checkResult = await runAuthorizationChecks(user);

  console.log(
    `[2/2] Anchoring ZK proof on Midnight (${config.simulate ? 'SIMULATED' : 'REAL'} mode)...`,
  );
  const anchored = await anchorAuthorizationProof(checkResult, config);

  printResult(anchored);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\n✗ Error: ${message}\n`);
  process.exitCode = 1;
});
