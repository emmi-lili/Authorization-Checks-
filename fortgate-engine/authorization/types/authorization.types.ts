/**
 * Shared types for the Fortgate ID Authorization Checks module.
 *
 * These describe the user input coming from KYC, the result of each individual
 * check (OFAC / black-gray list / PEP), and the aggregated authorization result
 * that is ultimately anchored on Midnight Network as a ZK proof.
 */

export type CheckStatus = 'PASS' | 'FAIL' | 'REVIEW';

export interface UserInput {
  userId: string; // ID interno del proceso KYC
  fullName: string;
  nationality: string; // ISO 3166-1 alpha-2
  idNumber: string; // número de documento
  birthDate: string; // ISO 8601
}

export interface OFACResult {
  status: CheckStatus;
  matchScore: number; // 0-100, simulado
  matchedEntry?: string;
}

export interface ListCheckResult {
  blacklisted: boolean;
  graylisted: boolean;
  matchedEntry?: string;
}

export interface PEPResult {
  isPEP: boolean;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  matchedEntry?: string;
}

export interface AuthorizationResult {
  userId: string;
  timestamp: string; // ISO 8601
  overallStatus: CheckStatus;
  ofac: OFACResult;
  listCheck: ListCheckResult;
  pep: PEPResult;
  proofCommitment?: string; // hash del ZK proof, lo llena midnight-connector
  midnightTxHash?: string; // tx hash en Midnight Devnet
}

/** Shapes of the mocked screening lists loaded from `mock-data/`. */

export interface OFACEntry {
  id: string;
  fullName: string;
  program: string;
  country: string;
}

export interface PEPEntry {
  fullName: string;
  position: string;
  country: string;
}

export interface ListEntry {
  idNumber: string;
  fullName: string;
  reason: string;
}

export interface BlacklistFile {
  blacklist: ListEntry[];
  graylist: ListEntry[];
}
