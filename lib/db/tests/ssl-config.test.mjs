import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { rootCertificates } from "node:tls";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildDatabaseConnectionOptions } from "../src/ssl-config.ts";

const projectCaPath = fileURLToPath(
  new URL("../../../certs/supabase-prod-ca-2021.crt", import.meta.url),
);
const projectCa = readFileSync(projectCaPath, "utf8");

test("remote Supabase URL always gets CA verification and strips URL SSL overrides", () => {
  const result = buildDatabaseConnectionOptions(
    "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=disable&sslrootcert=%2Ftmp%2Fwrong.crt&application_name=stage2-test",
    {
      NODE_ENV: "development",
      SUPABASE_DB_CA_CERT_PATH: projectCaPath,
    },
  );

  assert.equal(result.ssl && result.ssl !== false, true);
  if (result.ssl === false) throw new Error("remote TLS was disabled");
  assert.equal(result.ssl.rejectUnauthorized, true);
  assert.equal(result.ssl.ca, projectCa);
  const parsed = new URL(result.connectionString);
  assert.equal(parsed.searchParams.has("sslmode"), false);
  assert.equal(parsed.searchParams.has("sslrootcert"), false);
  assert.equal(parsed.searchParams.get("application_name"), "stage2-test");
});

test("DB_SSL=false is rejected for remote development databases", () => {
  assert.throws(
    () =>
      buildDatabaseConnectionOptions(
        "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
        { NODE_ENV: "development", DB_SSL: "false" },
      ),
    /DB_SSL=false is permitted only/,
  );
});

test("loopback test database defaults to plaintext without a CA file", () => {
  const result = buildDatabaseConnectionOptions(
    "postgresql://test:test@127.0.0.1:5432/test?sslmode=disable",
    { NODE_ENV: "test" },
  );
  assert.equal(result.ssl, false);
  assert.equal(new URL(result.connectionString).searchParams.has("sslmode"), false);
});

test("missing CA fails closed instead of disabling verification", () => {
  assert.throws(
    () =>
      buildDatabaseConnectionOptions(
        "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
        {
          NODE_ENV: "development",
          SUPABASE_DB_CA_CERT_PATH: "/definitely/missing/supabase-ca.crt",
        },
      ),
    /refusing an unverified TLS connection/,
  );
});

test("malformed CA fails closed", () => {
  const dir = mkdtempSync(join(tmpdir(), "stage2-db-ca-"));
  const path = join(dir, "bad-ca.crt");
  try {
    writeFileSync(path, "not a PEM certificate", "utf8");
    assert.throws(
      () =>
        buildDatabaseConnectionOptions(
          "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
          { NODE_ENV: "development", SUPABASE_DB_CA_CERT_PATH: path },
        ),
      /not a valid PEM certificate/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects a valid but unpinned root CA", () => {
  const otherCa = rootCertificates.find((pem) => {
    const fingerprint = new X509Certificate(pem).fingerprint256
      .replaceAll(":", "")
      .toLowerCase();
    return fingerprint !== "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa";
  });
  assert.ok(otherCa, "Node must expose at least one non-Supabase root CA");

  const dir = mkdtempSync(join(tmpdir(), "stage2-db-other-ca-"));
  const path = join(dir, "other-root.crt");
  try {
    writeFileSync(path, otherCa, "utf8");
    assert.throws(
      () =>
        buildDatabaseConnectionOptions(
          "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
          { NODE_ENV: "development", SUPABASE_DB_CA_CERT_PATH: path },
        ),
      /fingerprint does not match the pinned root/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local development loopback fixture may use plaintext without permitting remote hosts", () => {
  const result = buildDatabaseConnectionOptions(
    "postgresql://test:test@127.0.0.1:5432/test",
    { NODE_ENV: "development", APP_ENV: "development", DB_SSL: "false" },
  );
  assert.equal(result.ssl, false);
});

test("production loopback and test remote hosts cannot disable TLS", () => {
  assert.throws(
    () =>
      buildDatabaseConnectionOptions(
        "postgresql://test:test@127.0.0.1:5432/test",
        { NODE_ENV: "production", APP_ENV: "production", DB_SSL: "false" },
      ),
    /DB_SSL=false is permitted only/,
  );
  assert.throws(
    () =>
      buildDatabaseConnectionOptions(
        "postgresql://test:test@aws-1-ap-southeast-2.pooler.supabase.com:5432/test",
        { NODE_ENV: "test", APP_ENV: "test", DB_SSL: "false" },
      ),
    /DB_SSL=false is permitted only/,
  );
});

test("remote test databases still require a verified CA", () => {
  assert.throws(
    () =>
      buildDatabaseConnectionOptions(
        "postgresql://app:dummy@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
        { NODE_ENV: "test", APP_ENV: "test" },
      ),
    /refusing an unverified TLS connection/,
  );
});
