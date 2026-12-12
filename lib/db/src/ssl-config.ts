import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";

const SSL_CONNECTION_PARAMETERS = [
  "sslmode",
  "sslrootcert",
  "sslcert",
  "sslkey",
  "sslpassword",
] as const;

const LOOPBACK_DATABASE_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);
const SUPABASE_ROOT_CA_SHA256 = "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa";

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
  const loopbackHost = LOOPBACK_DATABASE_HOSTS.has(url.hostname);
  const localTestDatabase = env.NODE_ENV === "test" && loopbackHost;
  const localDevelopmentDatabase =
    env.NODE_ENV === "development" &&
    env.APP_ENV === "development" &&
    loopbackHost;

  if (sslDisabled && !localTestDatabase && !localDevelopmentDatabase) {
    throw new Error(
      "DB_SSL=false is permitted only for test or local development with a loopback database host.",
    );
  }

  for (const parameter of SSL_CONNECTION_PARAMETERS) {
    url.searchParams.delete(parameter);
  }

  // Disposable loopback test databases use no TLS listener. Remote hosts,
  // including remote databases used by tests, always require verified TLS.
  if (localTestDatabase || (sslDisabled && localDevelopmentDatabase)) {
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

  let actualFingerprint: string;
  try {
    actualFingerprint = new X509Certificate(ca).fingerprint256
      .replaceAll(":", "")
      .toLowerCase();
  } catch {
    throw new Error("Supabase database CA certificate could not be parsed.");
  }

  if (actualFingerprint !== SUPABASE_ROOT_CA_SHA256) {
    throw new Error(
      "Supabase database CA certificate fingerprint does not match the pinned root.",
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
