import { X509Certificate } from "node:crypto";
import type { ConnectionOptions } from "node:tls";

const EXPECTED_CST_DEV_ROOT_SHA256 =
  "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa";

// Public Supabase Root 2021 CA. Pinning the certificate fingerprint prevents
// a writable path or appended PEM from silently expanding the trust store.
const CST_DEV_SUPABASE_ROOT_CA = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----
`;

export interface DatabaseSslConfigInput {
  nodeEnv?: string;
  dbSsl?: string;
  ci?: string;
  connectionString?: string;
}

function allowSyntheticPlaintext(input: DatabaseSslConfigInput): boolean {
  if (!input.connectionString) return false;
  try {
    const host = new URL(input.connectionString).hostname;
    const localSyntheticHost = [
      "localhost",
      "127.0.0.1",
      "::1",
      "synthetic-pg",
    ].includes(host);
    if (input.nodeEnv === "test") return localSyntheticHost;
    if (input.dbSsl !== "false") return false;
    if (["localhost", "127.0.0.1", "::1"].includes(host)) return true;
    return input.ci === "true" && host === "synthetic-pg";
  } catch {
    return false;
  }
}

/**
 * DEV uses the pinned Supabase Root 2021 CA and mandatory hostname validation.
 * The only plaintext exception is a synthetic test database (or the isolated
 * CI image smoke host); production behavior is intentionally unchanged here.
 */
export function createDatabaseSslConfig(
  input: DatabaseSslConfigInput = {},
): false | ConnectionOptions {
  const nodeEnv = input.nodeEnv ?? process.env.NODE_ENV;
  const dbSsl = input.dbSsl ?? process.env.DB_SSL;
  const ci = input.ci ?? process.env.CI;
  const connectionString =
    input.connectionString ??
    process.env[nodeEnv === "production" ? "SUPABASE_DATABASE_URL" : "SUPABASE_DATABASE_URL_DEV"];

  if (nodeEnv === "production") {
    return dbSsl === "false" ? false : { rejectUnauthorized: false };
  }

  if (allowSyntheticPlaintext({ nodeEnv, dbSsl, ci, connectionString })) return false;
  if (dbSsl === "false") throw new Error("DB_SSL_DISABLE_FORBIDDEN");

  if (!connectionString) throw new Error("DEV_DATABASE_URL_REQUIRED_FOR_TLS_SCOPE");
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("DEV_DATABASE_URL_INVALID_FOR_TLS_SCOPE");
  }
  const allowedHosts = [
    "aws-1-ap-southeast-2.pooler.supabase.com",
    "db.xssrfshdrtdfupgqwfdw.supabase.co",
  ];
  if (!allowedHosts.includes(parsed.hostname)) {
    throw new Error("DEV_DATABASE_HOST_OUT_OF_SCOPE");
  }
  let username = "";
  try {
    username = decodeURIComponent(parsed.username);
  } catch {
    throw new Error("DEV_DATABASE_URL_INVALID_FOR_TLS_SCOPE");
  }
  const projectSuffix = ".xssrfshdrtdfupgqwfdw";
  const roleName = username.endsWith(projectSuffix)
    ? username.slice(0, -projectSuffix.length)
    : "";
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !allowedHosts.includes(parsed.hostname) ||
    parsed.port !== "5432" ||
    parsed.pathname !== "/postgres" ||
    parsed.searchParams.size !== 0 ||
    parsed.hash !== "" ||
    !/^[a-z][a-z0-9_]*$/.test(roleName) ||
    !parsed.password
  ) {
    throw new Error("DEV_DATABASE_TARGET_SCOPE_MISMATCH");
  }

  const certificate = new X509Certificate(CST_DEV_SUPABASE_ROOT_CA);
  const fingerprint = certificate.fingerprint256.replaceAll(":", "").toLowerCase();
  if (fingerprint !== EXPECTED_CST_DEV_ROOT_SHA256) {
    throw new Error("CST_DEV_SUPABASE_ROOT_CA_FINGERPRINT_MISMATCH");
  }

  return {
    ca: CST_DEV_SUPABASE_ROOT_CA,
    rejectUnauthorized: true,
  };
}
