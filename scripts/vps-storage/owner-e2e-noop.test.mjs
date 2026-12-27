import { mkdtemp, mkdir, writeFile, chmod, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";
import { verifyOwnerVpsStoragePermit } from "./owner-permit-verifier.mjs";
import { recordSyntheticPermitSimulation } from "./synthetic-receipts.mjs";

const NOW=Date.parse("2026-12-27T12:00:00.000Z");
function makeClaims(){return {version:1,environment:"CST-DEV",permitId:"11111111-1111-4111-8111-111111111111",nonce:"22222222-2222-4222-8222-222222222222",keyId:"owner-vps-storage-v3",category:"docker-images",resourceId:"sha256:synthetic-only",resourceFingerprint:"a".repeat(64),previewDigest:"b".repeat(64),requesterSubject:"requester",approverSubject:"independent-approver",approvalReference:"owner-approval-synthetic",reason:"E2E synthetic no-op test",issuedAt:"2026-12-27T11:59:00.000Z",expiresAt:"2026-12-27T12:02:00.000Z",maxOperations:1};}
async function setup(root){
 const trustDir=join(root,"trust");const receiptDir=join(root,"receipts");
 await mkdir(trustDir,{mode:0o750});await chmod(trustDir,0o750);
 await mkdir(receiptDir,{mode:0o700});await chmod(receiptDir,0o700);
 const pair=generateKeyPairSync("ed25519");const pem=pair.publicKey.export({type:"spki",format:"pem"});
 const fp=createHash("sha256").update(pair.publicKey.export({type:"spki",format:"der"})).digest("hex");
 const trustPath=join(trustDir,"trusted-keys.json");
 await writeFile(trustPath,JSON.stringify({version:1,environment:"CST-DEV",keys:[{keyId:"owner-vps-storage-v3",algorithm:"Ed25519",publicKeyPem:pem,fingerprintSha256:fp}]}),{mode:0o400});await chmod(trustPath,0o400);
 return {pair,trustPath,receiptDir};
}

test("Owner signature to durable nonce callback to no-op receipt E2E",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-owner-e2e-"));
 try{
  const f=await setup(root);const payload=makeClaims();
  const envelope={payload,signature:sign(null,Buffer.from(canonicalJson(payload)),f.pair.privateKey).toString("base64url")};
  const consumed=new Set();let consumeCalls=0;
  const verified=await verifyOwnerVpsStoragePermit(envelope,{trustConfigPath:f.trustPath,expectedUid:process.getuid(),nowMs:NOW,expectedPreviewDigest:payload.previewDigest,expectedResourceFingerprint:payload.resourceFingerprint,expectedCategory:payload.category,expectedResourceId:payload.resourceId,consumeNonce:async claims=>{consumeCalls++;if(consumed.has(claims.nonce))return false;consumed.add(claims.nonce);return true;}});
  const result=await recordSyntheticPermitSimulation(verified,{receiptDir:f.receiptDir,expectedUid:process.getuid(),now:()=>new Date(NOW)});
  assert.equal(consumeCalls,1);assert.equal(result.operationCount,0);assert.equal(result.status,"simulation-recorded");
  const names=await readdir(f.receiptDir);assert.equal(names.length,2);
  const receipts=await Promise.all(names.map(n=>readFile(join(f.receiptDir,n),"utf8").then(JSON.parse)));
  assert.deepEqual(receipts.map(x=>x.phase).sort(),["complete","intent"]);
  assert.ok(receipts.every(x=>x.result==="SIMULATION_ONLY"||x.result==="NO_RESOURCE_OPERATION"));
 }finally{await rm(root,{recursive:true,force:true});}
});

test("invalid signature fails before nonce callback and receipt creation",async()=>{
 const root=await mkdtemp(join(tmpdir(),"vps-owner-e2e-deny-"));
 try{
  const f=await setup(root);const payload=makeClaims();
  const envelope={payload,signature:"A".repeat(86)};let consumeCalls=0;
  await assert.rejects(verifyOwnerVpsStoragePermit(envelope,{trustConfigPath:f.trustPath,expectedUid:process.getuid(),nowMs:NOW,consumeNonce:async()=>{consumeCalls++;return true;}}),/signature/);
  assert.equal(consumeCalls,0);assert.deepEqual(await readdir(f.receiptDir),[]);
 }finally{await rm(root,{recursive:true,force:true});}
});
