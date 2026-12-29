import test from "node:test";
import assert from "node:assert/strict";
import { consumeVpsDeletionPermitNonce } from "./vps-storage-nonce-ledger.mjs";

const claims = () => ({
  nonce: "22222222-2222-4222-8222-222222222222",
  permitId: "11111111-1111-4111-8111-111111111111",
  environment: "CST-DEV",
  previewDigest: "a".repeat(64),
  resourceFingerprint: "b".repeat(64),
  requesterSubject: "owner-requester",
  approverSubject: "independent-approver",
  issuedAt: "2026-12-27T11:59:00.000Z",
  expiresAt: "2026-12-27T12:02:00.000Z",
});

test("nonce consume uses one atomic insert and commits on first use", async () => {
  const calls=[];
  const client={query:async(sql,params)=>{calls.push({sql,params}); if(sql.startsWith("INSERT")) return {rowCount:1,rows:[{nonce:params[0]}]}; return {rowCount:null,rows:[]};}};
  assert.equal(await consumeVpsDeletionPermitNonce(client,claims()),true);
  assert.equal(calls[0].sql,"BEGIN");
  assert.equal(calls[1].sql,"SET LOCAL ROLE vps_storage_nonce_writer_dev");
  assert.match(calls[2].sql,/ON CONFLICT DO NOTHING/);
  assert.doesNotMatch(calls[2].sql,/RETURNING/);
  assert.equal(calls[3].sql,"COMMIT");
});

test("duplicate nonce or permit ID is rejected without replay", async () => {
  const calls=[];
  const client={query:async(sql)=>{calls.push(sql);if(sql.startsWith("INSERT"))return {rowCount:0,rows:[]};return {rowCount:null,rows:[]};}};
  assert.equal(await consumeVpsDeletionPermitNonce(client,claims()),false);
  assert.equal(calls.at(-1),"COMMIT");
});

test("invalid claims fail before database transaction", async () => {
  const client={query:async()=>{throw new Error("must not query");}};
  for (const mutate of [
    p=>p.environment="PROD",
    p=>p.approverSubject=p.requesterSubject,
    p=>p.previewDigest="bad",
    p=>p.expiresAt="2026-12-27T12:10:00.000Z",
  ]) { const p=claims();mutate(p);await assert.rejects(consumeVpsDeletionPermitNonce(client,p)); }
});

test("database failure rolls back transaction", async () => {
  const calls=[];
  const client={query:async(sql)=>{calls.push(sql);if(sql.startsWith("INSERT"))throw new Error("db unavailable");return {rowCount:null,rows:[]};}};
  await assert.rejects(consumeVpsDeletionPermitNonce(client,claims()),/db unavailable/);
  assert.deepEqual(calls,["BEGIN","SET LOCAL ROLE vps_storage_nonce_writer_dev",calls[2],"ROLLBACK"]);
});
