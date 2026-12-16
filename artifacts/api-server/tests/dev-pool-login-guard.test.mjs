import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import pg from "pg";
import { devPoolLoginOptions } from "../../../lib/db/src/dev-pool-login-guard.mjs";

const url = "postgresql://postgres.xssrfshdrtdfupgqwfdw@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres";
const env = { NODE_ENV: "development", APP_ENV: "development" };
const failure = (code, message = "denied") => Object.assign(new Error(message), { code });

function fixture(t, handshake) {
  let calls = 0;
  let time = 0;
  class Offline extends pg.Client {
    async connect() {
      calls++;
      await tick();
      await handshake(calls);
      return this;
    }
    end(cb) { if (cb) cb(); }
  }
  const options = devPoolLoginOptions(Offline, url, env, () => time);
  assert.ok(options.Client.prototype instanceof Offline);
  const pool = new pg.Pool({ ...options, max: 8, connectionTimeoutMillis: 1000 });
  t.after(() => pool.end());
  return { pool, calls: () => calls, advance: (ms) => { time += ms; }, Client: options.Client };
}

test("only the two explicit DEV flags and exact application pool match", () => {
  for (const which of ["NODE_ENV", "APP_ENV"]) {
    for (const value of [undefined, "test", "production"]) {
      assert.deepEqual(devPoolLoginOptions(pg.Client, url, { ...env, [which]: value }), {});
    }
  }
  for (const variant of ["invalid", url.replace("5432", "6543"), url.replace("postgres.", "reader."),
      url.replace("pooler.", "other."), url.replace("xssr", "other"), url.replace("/postgres", "/other"),
      url.replace("postgresql:", "http:")]) {
    assert.deepEqual(devPoolLoginOptions(pg.Client, variant, env), {});
  }
  assert.ok(devPoolLoginOptions(pg.Client, url + "?sslmode=verify-full", env).Client);
  const source = readFileSync(new URL("../../../lib/db/src/index.ts", import.meta.url), "utf8");
  assert.match(source, /new Pool\(\{\s*\.\.\.devPoolLoginOptions\(pg.Client, connectionString, process.env\)/);
});

for (const error of [failure("28P01"), failure("28000"), failure("XX000", "password authentication failed")]) {
  test("concurrent and later checkouts stop after one rejected login " + error.code, async t => {
    const f = fixture(t, () => { throw error; });
    const results = await Promise.allSettled(Array.from({ length: 25 }, () => f.pool.connect()));
    assert.equal(results.filter(x => x.status === "rejected").length, 25);
    assert.equal(results[0].reason, error);
    f.advance(24 * 3600_000);
    await assert.rejects(f.pool.connect(), /RELOAD_REQUIRED/);
    assert.equal(f.calls(), 1);
    assert.equal(f.pool.totalCount, 0);
    const fresh = fixture(t, () => {});
    (await fresh.pool.connect()).release();
    assert.equal(fresh.calls(), 1);
  });
}

test("temporary blocks are different from a rejected password and schedule no retries", async t => {
  const f = fixture(t, n => { if (n === 1) throw failure("28000", "Too many authentication failures. Connections are temporarily blocked"); });
  await assert.rejects(f.pool.connect(), /temporarily blocked/);
  f.advance(299999);
  await assert.rejects(f.pool.connect(), /TEMPORARILY_BLOCKED/);
  f.advance(1);
  assert.equal(f.calls(), 1);
  (await f.pool.connect()).release();
  assert.equal(f.calls(), 2);
});

test("a transient error does not latch and two established clients can run concurrently", async t => {
  const f = fixture(t, n => { if (n === 1) throw failure("ETIMEDOUT"); });
  await assert.rejects(f.pool.connect(), { code: "ETIMEDOUT" });
  const [a,b] = await Promise.all([f.pool.connect(),f.pool.connect()]);
  assert.notEqual(a,b);
  a.release();
  b.release();
  assert.equal(f.calls(), 3);
});

test("discarded clients never open a late connection", async t => {
  const f = fixture(t, () => {});
  const client = new f.Client();
  client.connection.stream.destroy();
  await assert.rejects(client.connect(), { code: "ETIMEDOUT" });
  assert.equal(f.calls(), 0);
});
