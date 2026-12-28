export function consumeVpsDeletionPermitNonce(client: { query: (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }> }, claims: Record<string, any>): Promise<boolean>;
