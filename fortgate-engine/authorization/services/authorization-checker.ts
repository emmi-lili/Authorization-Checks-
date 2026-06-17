/**
 * Authorization checker.
 *
 * Runs the three compliance checks (OFAC screening, black/gray list, PEP) against
 * the MOCKED local JSON lists. There are no external HTTP calls here — everything
 * resolves against the bundled `mock-data/` files.
 *
 * The aggregated result is what later gets turned into a ZK proof and anchored on
 * Midnight Network by the midnight-connector. No personal data leaves this layer.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import type {
  AuthorizationResult,
  BlacklistFile,
  CheckStatus,
  ListCheckResult,
  OFACEntry,
  OFACResult,
  PEPEntry,
  PEPResult,
  UserInput,
} from '../types/authorization.types.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const MOCK_DATA_DIR = path.resolve(currentDir, '..', 'mock-data');

async function loadJson<T>(fileName: string): Promise<T> {
  const raw = await readFile(path.join(MOCK_DATA_DIR, fileName), 'utf8');
  return JSON.parse(raw) as T;
}

/** Lowercase + collapse whitespace so naive comparisons are stable. */
function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Very small fuzzy match score (0-100) used to simulate an OFAC name-matching
 * engine. It is intentionally simple ("includes" + token overlap), not a real
 * Jaro-Winkler/edit-distance implementation.
 */
function fuzzyScore(candidate: string, target: string): number {
  const a = normalize(candidate);
  const b = normalize(target);

  if (a === b) return 100;
  if (a.includes(b) || b.includes(a)) return 85;

  const aTokens = new Set(a.split(' '));
  const bTokens = new Set(b.split(' '));
  let shared = 0;
  for (const token of aTokens) {
    if (bTokens.has(token)) shared += 1;
  }
  const overlap = shared / Math.max(aTokens.size, bTokens.size);
  return Math.round(overlap * 100);
}

export async function runOFACCheck(user: UserInput): Promise<OFACResult> {
  const list = await loadJson<OFACEntry[]>('ofac-list.json');

  let bestScore = 0;
  let bestEntry: string | undefined;

  for (const entry of list) {
    const score = fuzzyScore(user.fullName, entry.fullName);
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry.fullName;
    }
  }

  let status: CheckStatus;
  if (bestScore > 70) {
    status = 'FAIL';
  } else if (bestScore >= 40) {
    status = 'REVIEW';
  } else {
    status = 'PASS';
  }

  return {
    status,
    matchScore: bestScore,
    matchedEntry: bestScore >= 40 ? bestEntry : undefined,
  };
}

export async function runListCheck(user: UserInput): Promise<ListCheckResult> {
  const { blacklist, graylist } = await loadJson<BlacklistFile>('blacklist.json');

  const matches = (entry: { idNumber: string; fullName: string }): boolean =>
    entry.idNumber === user.idNumber ||
    normalize(entry.fullName) === normalize(user.fullName);

  const blacklistMatch = blacklist.find(matches);
  const graylistMatch = graylist.find(matches);

  return {
    blacklisted: Boolean(blacklistMatch),
    graylisted: Boolean(graylistMatch),
    matchedEntry: (blacklistMatch ?? graylistMatch)?.fullName,
  };
}

export async function runPEPCheck(user: UserInput): Promise<PEPResult> {
  const list = await loadJson<PEPEntry[]>('pep-list.json');

  const match = list.find(
    (entry) => normalize(entry.fullName) === normalize(user.fullName),
  );

  if (!match) {
    return { isPEP: false };
  }

  return {
    isPEP: true,
    riskLevel: 'HIGH',
    matchedEntry: match.fullName,
  };
}

export function deriveOverallStatus(
  ofac: OFACResult,
  listCheck: ListCheckResult,
  pep: PEPResult,
): CheckStatus {
  // Any hard failure dominates.
  if (ofac.status === 'FAIL' || listCheck.blacklisted) {
    return 'FAIL';
  }
  // Soft signals require manual review.
  if (ofac.status === 'REVIEW' || listCheck.graylisted || pep.isPEP) {
    return 'REVIEW';
  }
  return 'PASS';
}

/**
 * Runs all three checks and aggregates them into a single AuthorizationResult.
 * The `proofCommitment` / `midnightTxHash` fields are left undefined here; they
 * are populated later by the midnight-connector after anchoring the ZK proof.
 */
export async function runAuthorizationChecks(
  user: UserInput,
): Promise<AuthorizationResult> {
  const [ofac, listCheck, pep] = await Promise.all([
    runOFACCheck(user),
    runListCheck(user),
    runPEPCheck(user),
  ]);

  const overallStatus = deriveOverallStatus(ofac, listCheck, pep);

  return {
    userId: user.userId,
    timestamp: new Date().toISOString(),
    overallStatus,
    ofac,
    listCheck,
    pep,
  };
}
