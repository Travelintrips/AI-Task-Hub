import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";
import { verifyOwnerVpsStoragePermit } from "./owner-permit-verifier.mjs";

const NOW=Date.parse("2026-12-27T12:00:00.000Z");
function claims(){return {
 version:1,environment:"CST-DEV",permitId:"11111111-1111-4111-8111-111111111111",
 nonce:"22222222-2222-4222-8222-222222222222",keyId:"owner-vps-storage-v3",
 category:"docker-images",resourceId:"sha256:synthetic",
 resourceFingerprint:"a".repeat(64),previewDigest:"b".repeat(64),
 requesterSubject:"requester",approverSubject:"independent-approver",
 approvalReference:"owner-approval-01",reason:"synthetic verifier test",
 issuedAt:"2026-12-27T11:59:00.000Z",expiresAt:"2026-12-27T12:02:00.000Z",
 maxOperations:1
};}

test("root trust config verifies and consumes valid synthetic Owner permit once",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-owner-verifier-"));
 try {
  const dir=join(root,"trust");await mkdir(dir,{mode:0o750});await chmod(dir,0o750);
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const pem=publicKey.export({type:"spki",format:"pem"});
  const {createHash}=await import("node:crypto");
  const fp=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
  const path=join(dir,"trusted-keys.json");
  await writeFile(path,JSON.stringify({version:1,environment:"CST-DEV",keys:[{keyId:"owner-vps-storage-v3",algorithm:"Ed25519",publicKeyPem:pem,fingerprintSha256:fp}]}),{mode:0o400});await chmod(path,0o400);
  const payload=claims();
  const envelope={payload,signature:sign(null,Buffer.from(canonicalJson(payload)),privateKey).toString("base64url")};
  let consumed=0;
  const result=await verifyOwnerVpsStoragePermit(envelope,{
   trustConfigPath:path,expectedUid:process.getuid(),nowMs:NOW,
   expectedPreviewDigest:payload.previewDigest,
   expectedResourceFingerprint:payload.resourceFingerprint,
   expectedCategory:payload.category,expectedResourceId:payload.resourceId,
   consumeNonce:async c=>{assert.equal(c.nonce,payload.nonce);consumed++;return consumed===1;}
  });
  assert.equal(result.verified,true);assert.equal(result.nonceConsumed,true);assert.equal(consumed,1);
 } finally {await rm(root,{recursive:true,force:true});}
});

test("rejects mismatched preview before nonce consumption",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-owner-verifier-"));
 try {
  const dir=join(root,"trust");await mkdir(dir,{mode:0o750});await chmod(dir,0o750);
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const pem=publicKey.export({type:"spki",format:"pem"});
  const {createHash}=await import("node:crypto");
  const fp=createHash("sha256").update(publicKey.export({type:"spki",format:"der"})).digest("hex");
  const path=join(dir,"trusted-keys.json");
  await writeFile(path,JSON.stringify({version:1,environment:"CST-DEV",keys:[{keyId:"owner-vps-storage-v3",algorithm:"Ed25519",publicKeyPem:pem,fingerprintSha256:fp}]}),{mode:0o400});await chmod(path,0o400);
  const payload=claims();
  const envelope={payload,signature:sign(null,Buffer.from(canonicalJson(payload)),privateKey).toString("base64url")};
  let consumed=0;
  await assert.rejects(verifyOwnerVpsStoragePermit(envelope,{
   trustConfigPath:path,expectedUid:process.getuid(),nowMs:NOW,
   expectedPreviewDigest:"c".repeat(64),consumeNonce:async()=>{consumed++;return true;}
  }),/preview digest mismatch/);
  assert.equal(consumed,0);
 } finally {await rm(root,{recursive:true,force:true});}
});
