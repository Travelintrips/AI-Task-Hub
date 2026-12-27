import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, verify } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";
import { signVpsStoragePermitLocally } from "./owner-sign-permit.mjs";

const NOW=Date.parse("2026-12-27T12:00:00.000Z");
function payload(){return {
 version:1,environment:"CST-DEV",permitId:"11111111-1111-4111-8111-111111111111",
 nonce:"22222222-2222-4222-8222-222222222222",keyId:"ownerKey1",
 category:"docker-images",resourceId:"sha256:synthetic",
 resourceFingerprint:"a".repeat(64),previewDigest:"b".repeat(64),
 requesterSubject:"requester",approverSubject:"independent-approver",
 approvalReference:"owner-approval-01",reason:"synthetic test only",
 issuedAt:"2026-12-27T11:59:00.000Z",expiresAt:"2026-12-27T12:02:00.000Z",
 maxOperations:1
};}

test("Owner-local signer signs only valid CST-DEV permit without exporting private key",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"vps-owner-sign-"));
 try {
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const keyPath=join(dir,"owner.pem");
  await writeFile(keyPath,privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600});
  await chmod(keyPath,0o600);
  const envelope=await signVpsStoragePermitLocally(payload(),keyPath,{expectedOwnerUid:process.getuid(),nowMs:NOW});
  assert.equal(verify(null,Buffer.from(canonicalJson(envelope.payload)),publicKey,Buffer.from(envelope.signature,"base64url")),true);
  assert.equal(envelope.payload.environment,"CST-DEV");
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("rejects insecure key mode and symlink key path",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"vps-owner-sign-"));
 try {
  const {privateKey}=generateKeyPairSync("ed25519");
  const keyPath=join(dir,"owner.pem");
  await writeFile(keyPath,privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o644});
  await assert.rejects(signVpsStoragePermitLocally(payload(),keyPath,{expectedOwnerUid:process.getuid(),nowMs:NOW}),/mode 0600/);
  const link=join(dir,"link.pem");
  const {symlink}=await import("node:fs/promises"); await symlink(keyPath,link);
  await assert.rejects(signVpsStoragePermitLocally(payload(),link,{expectedOwnerUid:process.getuid(),nowMs:NOW}));
 } finally { await rm(dir,{recursive:true,force:true}); }
});

test("rejects PROD, same approver and excessive lifetime",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"vps-owner-sign-"));
 try {
  const {privateKey}=generateKeyPairSync("ed25519"); const keyPath=join(dir,"owner.pem");
  await writeFile(keyPath,privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600}); await chmod(keyPath,0o600);
  for(const mutate of [p=>p.environment="PROD",p=>p.approverSubject=p.requesterSubject,p=>p.expiresAt="2026-12-27T12:10:00.000Z"]){
   const p=payload();mutate(p);await assert.rejects(signVpsStoragePermitLocally(p,keyPath,{expectedOwnerUid:process.getuid(),nowMs:NOW}));
  }
 } finally { await rm(dir,{recursive:true,force:true}); }
});
