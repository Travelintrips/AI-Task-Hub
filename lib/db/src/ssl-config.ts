import { readFileSync } from "node:fs";

const SSL_CONNECTION_PARAMETERS = [
  "sslmode",
  "sslrootcert",
  "sslcert",
  "sslkey",
  "sslpassword",
] as const;

const LOOPBACK_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export interface DatabaseConnectionOptions {
  connectionString: string;
  ssl: false | { ca: string; rejectUnauthorized: true };
}

/**
 * Build a fail-closed node-postgres connection configuration.
 *
 * Supabase's CA is not in the standard Node trust store. The CA file is
 * installed in the runtime image at /app/certs/supabase-prod-ca-2021.crt.
 * An explicit path may be supplied for local development or certificate
 * rotation. SSL query parameters are removed because node-postgres parses
 * them independently and they can override the explicit ssl object.
 */
export function buildDatabaseConnectionOptions(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
): DatabaseConnectionOptions {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("Database connection string is not a valid PostgreSQL URL.");
  }

  const sslDisabled = env.DB_SSL?.trim().toLowerCase() === "false";
  if (sslDisabled) {
    const testOnlyLoopback =
      env.NODE_ENV === "test" && LOOPBACK_DATABASE_HOSTS.has(url.hostname);
    if (!testOnlyLoopback) {
      throw new Error(
        "DB_SSL=false is permitted only for NODE_ENV=test with a loopback database host.",
      );
    }
  }

  for (const parameter of SSL_CONNECTION_PARAMETERS) {
    url.searchParams.delete(parameter);
  }

  if (sslDisabled) {
    return { connectionString: url.toString(), ssl: false };
  }

  const caPath =
    env.SUPABASE_DB_CA_CERT_PATH?.trim() ||
    "/app/certs/supabase-prod-ca-2021.crt";

  let ca: string;
  try {
    ca = readFileSync(caPath, "utf8");
  } catch {
    throw new Error(
      "Supabase database CA certificate is missing; refusing an unverified TLS connection.",
    );
  }

  if (
    !ca.includes("-----BEGIN CERTIFICATE-----") ||
    !ca.includes("-----END CERTIFICATE-----")
  ) {
    throw new Error(
      "Supabase database CA certificate is not a valid PEM certificate.",
    );
  }

  return {
    connectionString: url.toString(),
    ssl: {
      ca,
      rejectUnauthorized: true,
    },
  };
}
