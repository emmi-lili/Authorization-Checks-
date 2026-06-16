import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Witnesses<PS> = {
  userIdHash(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  timestampHash(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  recordAuthorizationCheck(context: __compactRuntime.CircuitContext<PS>,
                           overallStatus_0: boolean): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type ProvableCircuits<PS> = {
  recordAuthorizationCheck(context: __compactRuntime.CircuitContext<PS>,
                           overallStatus_0: boolean): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type PureCircuits = {
  computeCommitment(userId_0: Uint8Array,
                    status_0: boolean,
                    timestamp_0: Uint8Array): Uint8Array;
}

export type Circuits<PS> = {
  computeCommitment(context: __compactRuntime.CircuitContext<PS>,
                    userId_0: Uint8Array,
                    status_0: boolean,
                    timestamp_0: Uint8Array): __compactRuntime.CircuitResults<PS, Uint8Array>;
  recordAuthorizationCheck(context: __compactRuntime.CircuitContext<PS>,
                           overallStatus_0: boolean): __compactRuntime.CircuitResults<PS, Uint8Array>;
}

export type Ledger = {
  authorizationRecords: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  readonly recordCount: bigint;
}

export type ContractReferenceLocations = any;

export declare const contractReferenceLocations : ContractReferenceLocations;

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>): __compactRuntime.ConstructorResult<PS>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
