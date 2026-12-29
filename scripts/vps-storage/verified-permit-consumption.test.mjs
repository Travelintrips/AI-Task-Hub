import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";
import { verifyAndConsumeVpsDeletionPermit } from "./verified-permit-consumption.mjs";

const {publicKey,privateKey}=generateKeyPairSync("ed25519");
const keys={ownerKey1:publicKey.export({type:"spki",format:"pem"})};
const now=Date.parse("2026-12-27T12:00:00.000Z");
function payload(){return {
 version:1,environment:"CST-DEV",permitId:"11111111-1111-4111-8111-111111111111",
 nonce:"22222222-2222-4222-8222-222222222222",keyId:"ownerKey1",
 category:"docker-images",resourceId:"sha256:synthetic",
 resourceFingerprint:"a".repeat(64),previewDigest:"b".repeat(64),
 requesterSubject:"requester",approverSubject:"independent-approver",
 approvalReference:"owner-event-01",reason:"synthetic only",
 issuedAt:"2026-12-27T11:59:00.000Z",expiresAt:"2026-12-27T12:02:00.000Z",
 maxOperations:1
};}
function envelope(p){return {payload:p,signature:sign(null,Buffer.from(canonicalJson(p)),privateKey).toString("base64url")};}
const baseOptions={keys,nowMs:now,expectedPreviewDigest:"b".repeat(64),
 expectedResourceFingerprint:"a".repeat(64),expectedCategory:"docker-images",
 expectedResourceId:"sha256:synthetic"};

test("valid signed permit consumes durable nonce exactly once",async()=>{
 const p=payload();let calls=0;
 const result=await verifyAndConsumeVpsDeletionPermit(envelope(p),{
  ...baseOptions,consumeNonce:async claims=>{calls++;assert.equal(claims.nonce,p.nonce);return true;}
 });
 assert.equal(result.nonceConsumed,true);assert.equal(calls,1);
});

test("ledger duplicate rejects after cryptographic verification",async()=>{
 await assert.rejects(verifyAndConsumeVpsDeletionPermit(envelope(payload()),{
  ...baseOptions,consumeNonce:async()=>false
 }),/already consumed/);
});

test("missing durable consumer fails closed",async()=>{
 await assert.rejects(verifyAndConsumeVpsDeletionPermit(envelope(payload()),baseOptions),/durable nonce consumer/);
});

test("invalid signature never reaches nonce ledger",async()=>{
 const p=payload();const e=envelope(p);e.signature="A".repeat(86);let calls=0;
 await assert.rejects(verifyAndConsumeVpsDeletionPermit(e,{
  ...baseOptions,consumeNonce:async()=>{calls++;return true;}
 }));
 assert.equal(calls,0);
});

test("resource or preview mismatch never consumes nonce",async()=>{
 for(const options of [{expectedResourceId:"different"},{expectedPreviewDigest:"c".repeat(64)}]){
  let calls=0;
  await assert.rejects(verifyAndConsumeVpsDeletionPermit(envelope(payload()),{
   ...baseOptions,...options,consumeNonce:async()=>{calls++;return true;}
  }));
  assert.equal(calls,0);
 }
});
