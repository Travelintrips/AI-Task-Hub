import type { Pool } from "pg";
import type { Uji10Trust } from "./uji10-task195-reconciliation.mjs";
export function configuredScope(env: NodeJS.ProcessEnv, hostname: string): boolean;
export function reserveReconciliation(pool: Pool, trust: Uji10Trust, ownerId: string): Promise<unknown>;
export function persistRecoveredSource(pool: Pool, trust: Uji10Trust, envelope: unknown): Promise<unknown>;
export function readReceiverEvidence(pool: Pool, trust: Uji10Trust): Promise<unknown>;
export function persistRecoveredAck(pool: Pool, trust: Uji10Trust, envelope: unknown): Promise<unknown>;
export function readReconciliation(pool: Pool, trust: Uji10Trust): Promise<unknown>;
export function loadScopedTrust(pool: Pool): Promise<Uji10Trust>;
