import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, chmod, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordSyntheticPermitSimulation } from "./synthetic-receipts.mjs";

const claims = {
 verified:true,nonceConsumed:true,environment:"CST-DEV",maxOperations:1,
 permitId:"11111111-1111-4111-8111-111111111111",
 nonce:"22222222-2222-4222-8222-222222222222",
 category:"docker-images",resourceFingerprint:"a".repeat(64),
 previewDigest:"b".repeat(64),requesterSubject:"requester",
 approverSubject:"independent-approver"
};

test("records fsynced intent and completion receipts without resource operations",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-storage-receipts-"));
 const dir=join(root,"receipts");await mkdir(dir,{mode:0o700});await chmod(dir,0o700);
 try {
  const result=await recordSyntheticPermitSimulation(claims,{receiptDir:dir,expectedUid:process.getuid(),now:()=>new Date("2026-12-27T12:00:00.000Z")});
  assert.equal(result.status,"simulation-recorded");
  assert.equal(result.operationCount,0);
  assert.deepEqual(result.receipts.map(x=>x.phase),["intent","complete"]);
  const names=await readdir(dir);assert.equal(names.length,2);
  const docs=await Promise.all(names.map(n=>readFile(join(dir,n),"utf8").then(JSON.parse)));
  assert.deepEqual(docs.map(x=>x.phase).sort(),["complete","intent"]);
  assert.ok(docs.every(x=>x.mode==="synthetic-no-op"));
 } finally {await rm(root,{recursive:true,force:true});}
});

test("rejects unverified claims and non-DEV scope",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-storage-receipts-"));
 const dir=join(root,"receipts");await mkdir(dir,{mode:0o700});await chmod(dir,0o700);
 try {
  await assert.rejects(recordSyntheticPermitSimulation({...claims,verified:false},{receiptDir:dir,expectedUid:process.getuid()}));
  await assert.rejects(recordSyntheticPermitSimulation({...claims,environment:"PROD"},{receiptDir:dir,expectedUid:process.getuid()}));
  assert.deepEqual(await readdir(dir),[]);
 } finally {await rm(root,{recursive:true,force:true});}
});

test("rejects receipt directory with permissive mode",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-storage-receipts-"));
 const dir=join(root,"receipts");await mkdir(dir,{mode:0o755});await chmod(dir,0o755);
 try {await assert.rejects(recordSyntheticPermitSimulation(claims,{receiptDir:dir,expectedUid:process.getuid()}));}
 finally {await rm(root,{recursive:true,force:true});}
});
