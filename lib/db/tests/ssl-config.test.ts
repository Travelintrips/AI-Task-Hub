import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseSslConfig } from "../src/ssl-config.ts";

const devUrl =
  "postgresql://synthetic.xssrfshdrtdfupgqwfdw:fake@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres";

test("DEV uses the pinned CST Supabase root and verifies hostname", () => {
  const config = createDatabaseSslConfig({
    nodeEnv: "development",
    connectionString: devUrl,
  });
  assert.equal(config === false, false);
  assert.equal(config.rejectUnauthorized, true);
  assert.match(config.ca, /BEGIN CERTIFICATE/);
});

test("DEV rejects DB_SSL=false for a real pooler target", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        dbSsl: "false",
        connectionString: devUrl,
      }),
    /DB_SSL_DISABLE_FORBIDDEN/,
  );
});

test("DEV rejects non-Supabase database hosts", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        connectionString: "postgresql://fake:fake@db.internal:5432/postgres",
      }),
    /DEV_DATABASE_HOST_OUT_OF_SCOPE/,
  );
});

test("isolated CI synthetic PostgreSQL host may disable TLS only for smoke tests", () => {
  assert.equal(
    createDatabaseSslConfig({
      nodeEnv: "development",
      dbSsl: "false",
      ci: "true",
      connectionString: "postgresql://fake:fake@synthetic-pg:5432/smoke",
    }),
    false,
  );
});

test("test mode may disable TLS only for a local synthetic host", () => {
  assert.equal(
    createDatabaseSslConfig({
      nodeEnv: "test",
      dbSsl: "false",
      connectionString: "postgresql://fake:fake@localhost:5432/smoke",
    }),
    false,
  );
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "test",
        dbSsl: "false",
        connectionString: devUrl,
      }),
    /DB_SSL_DISABLE_FORBIDDEN/,
  );
});

test("CI cannot disable TLS for a real Supabase host", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        dbSsl: "false",
        ci: "true",
        connectionString: devUrl,
      }),
    /DB_SSL_DISABLE_FORBIDDEN/,
  );
});

test("production behavior remains unchanged in this DEV-only patch", () => {
  assert.deepEqual(
    createDatabaseSslConfig({
      nodeEnv: "production",
      connectionString: "postgresql://synthetic:synthetic@prod.invalid/postgres",
    }),
    { rejectUnauthorized: false },
  );
});

test("DEV rejects another Supabase project role suffix", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        connectionString:
          "postgresql://postgres.otherprojectref000000:fake@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres",
      }),
    /DEV_DATABASE_TARGET_SCOPE_MISMATCH/,
  );
});

test("DEV rejects DSN query parameters that could override TLS settings", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        connectionString: devUrl + "?sslmode=disable",
      }),
    /DEV_DATABASE_TARGET_SCOPE_MISMATCH/,
  );
});

test("DEV rejects pooler port downgrade", () => {
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        connectionString:
          "postgresql://postgres.xssrfshdrtdfupgqwfdw:fake@aws-1-ap-southeast-2.pooler.supabase.com:6543/postgres",
      }),
    /DEV_DATABASE_TARGET_SCOPE_MISMATCH/,
  );
});

test("test mode preserves local synthetic DB URLs without an explicit DB_SSL flag", () => {
  assert.equal(
    createDatabaseSslConfig({
      nodeEnv: "test",
      connectionString: "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic",
    }),
    false,
  );
});

test("loopback fixtures may disable TLS but non-CI synthetic network hosts may not", () => {
  assert.equal(
    createDatabaseSslConfig({
      nodeEnv: "development",
      dbSsl: "false",
      ci: "true",
      connectionString: "postgresql://synthetic:synthetic@127.0.0.1:54321/synthetic",
    }),
    false,
  );
  assert.throws(
    () =>
      createDatabaseSslConfig({
        nodeEnv: "development",
        dbSsl: "false",
        ci: "false",
        connectionString: "postgresql://synthetic:synthetic@synthetic-pg:5432/synthetic",
      }),
    /DB_SSL_DISABLE_FORBIDDEN/,
  );
});
