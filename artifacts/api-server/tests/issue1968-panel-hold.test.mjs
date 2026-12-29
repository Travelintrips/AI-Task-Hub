import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { test } from "node:test";
import { createIssue1968Hold } from "../src/lib/issue1968-panel-hold.ts";

const host = "dev-ai-task.cstlogistic.co.id";
const env = {
  ISSUE1968_PANEL_HOLD_ENABLED: "true",
  NODE_ENV: "development",
  APP_ENV: "development",
  PUBLIC_APP_BASE_URL: "https://" + host,
};
const page = "/gpt02-owner-approval/issue1968";
const html = readFileSync(new URL("../dist/issue1968-hold.html", import.meta.url));
const source = readFileSync(new URL("../../../scripts/dev/issue1968-panel-hold/index.html", import.meta.url));
const expected = { status: "HOLD", otpEnabled: false, approvalEnabled: false };

async function fixture(t, readPage = () => html) {
  const handler = createIssue1968Hold(env, readPage);
  assert.equal(typeof handler, "function");
  const server = createServer((req, res) => handler(req, res, () => {
    res.writeHead(418);
    res.end("next");
  }));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return (path, method = "GET", headers = {}) => new Promise((resolve, reject) => {
    const opts = { hostname: "127.0.0.1", port: server.address().port, agent: false,
      path, method, headers: { host, ...headers }, timeout: 3000 };
    const req = request(opts, res => {
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers,
        body: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("local test timeout")));
    req.end();
  });
}

test("disabled by default and outside the exact DEV environment", () => {
  let reads = 0;
  for (const change of [
    { ISSUE1968_PANEL_HOLD_ENABLED: undefined }, { ISSUE1968_PANEL_HOLD_ENABLED: "false" },
    { ISSUE1968_PANEL_HOLD_ENABLED: "1" }, { NODE_ENV: "production" },
    { APP_ENV: "production" }, { APP_ENV: undefined }, { NODE_ENV: undefined },
    { PUBLIC_APP_BASE_URL: undefined }, { PUBLIC_APP_BASE_URL: "https://other.invalid" },
  ]) {
    assert.equal(createIssue1968Hold({ ...env, ...change }, () => { reads++; return html; }), undefined);
  }
  assert.equal(reads, 0);
});

test("built asset is identical to the reviewed page and served without requests", async t => {
  assert.deepEqual(html, source);
  const send = await fixture(t);
  const r = await send(page + "?test=ignored");
  assert.equal(r.status, 200);
  assert.equal(r.body, source.toString());
  assert.match(r.body, /OTP nonaktif/);
  assert.doesNotMatch(r.body, /<(script|form|button|link|iframe|input|a)\b/i);
  assert.equal(r.headers["cache-control"], "no-store");
  assert.equal(r.headers["referrer-policy"], "no-referrer");
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  assert.equal(r.headers["set-cookie"], undefined);
  assert.equal(r.headers.location, undefined);
  const style = r.body.split("<style>")[1].split("</style>")[0];
  const stylePin = createHash("sha256").update(style).digest("base64");
  for (const rule of ["default-src 'none'", "script-src 'none'", "connect-src 'none'",
      "frame-ancestors 'none'", "form-action 'none'", "style-src 'sha256-" + stylePin + "'"]) {
    assert.ok(r.headers["content-security-policy"].includes(rule));
  }
});

test("HEAD is empty, mutations receive 405", async t => {
  const send = await fixture(t);
  const head = await send(page, "HEAD", { host: host + ":443" });
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
  assert.equal(Number(head.headers["content-length"]), html.length);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
    const r = await send(page, method);
    assert.equal(r.status, 405);
    assert.equal(r.headers.allow, "GET, HEAD");
  }
});

test("three OTP endpoints and two obsolete assets always return a static HOLD", async t => {
  const send = await fixture(t);
  for (const path of [page + "/assets/panel.js", page + "/assets/panel.css",
      ...["status", "issue", "confirm"].map(p => "/api/auth/issue1968/owner-otp/" + p)]) {
    for (const method of ["GET", "POST", "HEAD", "OPTIONS"]) {
      const r = await send(path, method);
      assert.equal(r.status, 503);
      assert.equal(r.headers["cache-control"], "no-store");
      assert.equal(r.headers["set-cookie"], undefined);
      if (method === "HEAD") assert.equal(r.body, "");
      else assert.deepEqual(JSON.parse(r.body), expected);
    }
  }
});

test("other pages and existing application routes fall through unchanged", async t => {
  const send = await fixture(t);
  for (const path of ["/", "/gpt02-owner-approval", "/onboarding", "/api/healthz",
      "/api/auth/google", "/api/auth/gpt02/b00106-owner-otp/status", page + "-other"]) {
    assert.equal((await send(path)).body, "next");
  }
});

test("only the configured host is eligible", async t => {
  const send = await fixture(t);
  const r = await send(page, "GET", { host: "other.invalid" });
  assert.equal(r.status, 404);
  assert.equal(r.body, "");
});

test("missing or changed HTML keeps the panel closed without interrupting other routes", async t => {
  for (const read of [() => { throw new Error("missing"); }, () => Buffer.from("changed")]) {
    const send = await fixture(t, read);
    const r = await send(page);
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(r.body), expected);
    assert.equal((await send("/api/healthz")).body, "next");
  }
});

test("the handler is mounted before CORS, parsers, sessions and the SPA", () => {
  const app = readFileSync(new URL("../src/app.ts", import.meta.url), "utf8");
  const before = app.indexOf("if (issue1968Hold) app.use(issue1968Hold)");
  assert.ok(before > 0);
  for (const next of ["cors({", "express.json(", 'app.use("/api", router)', "express.static("]) {
    assert.ok(app.indexOf(next) > before);
  }
});
