// Explicit ROOT-only B001-06 retry1 custody after a second, newly approved
// reclaim. Reads immutable first successor bytes, never overwrites any journal.
import {readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readProtectedFile} from './b00105-initial-cli.mjs';
import {prepareReclaimedCustody,materializeReclaimedCustody,verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
const B='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
export const RETRY1_PREVIOUS_DIR='/etc/ai-task/b00106-reclaimed-'+B;
export const RETRY1_AUTHORIZED_DIR='/etc/ai-task/b00106-retry1-authorized-'+B;
export const RETRY1_SUCCESSOR_DIR='/etc/ai-task/b00106-reclaimed-retry1-'+B;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=c=>{throw Error('B00106_RETRY1_CUSTODY_'+c);};
const fileNames=['state.json','plan.json','owner-link-readback.json','reclaim-claim-receipt.json','reclaim-server-readback.json','reclaim-root-release.json'];
export function inspectRetry1CustodyBytes(inputs,previous,{now=Date.now()}={}) {
  if(!inputs||!previous||!Number.isFinite(now))fail('MISSING_INPUT');
  for(const n of ['state.json','plan.json','owner-link-readback.json']) {
    if(typeof previous[n]!=='string'||inputs[n]!==previous[n])fail('PREVIOUS_CUSTODY_MISMATCH');
  }
  for(const n of fileNames)if(typeof inputs[n]!=='string')fail('INCOMPLETE_AUTHORIZED_INPUTS');
  let prior,claim,readback,root;
  try {
    prior=JSON.parse(previous['state.json']);
    claim=JSON.parse(inputs['reclaim-claim-receipt.json']);
    readback=JSON.parse(inputs['reclaim-server-readback.json']);
    root=JSON.parse(inputs['reclaim-root-release.json']);
  }catch{fail('INVALID_PROTECTED_JSON');}
  const old=prior?.steps?.['initial-claim']?.result?.task;
  if(prior?.steps?.['native-initial']?.intent!==true||
     Object.hasOwn(prior.steps['native-initial'],'result')||
     typeof old?.lease_token!=='string'||Date.parse(old?.lease_until)>=now)
    fail('PREVIOUS_NATIVE_OR_LEASE_CHANGED');
  if(claim?.scope!=='CST-DEV-B00106-RETRY1-NO-EFFECT'||claim?.accepted!==true||
     claim?.reclaim!==true||claim?.task?.id!==B||claim?.task?.owner!=='gpt02-dev'||
     claim?.task?.status!=='RUNNING'||claim.task.lease_token===old.lease_token||
     !/^[a-f0-9-]{36}$/.test(claim?.currentClaimReceiptId??'')||
     Date.parse(claim.task.lease_until)-now<360000)
    fail('UNAUTHORIZED_RETRY_CLAIM');
  if(root?.originalJournalSha256!==sha(previous['state.json'])||
     claim?.attestedSuccessorJournalSha256!==sha(previous['state.json'])||
     readback?.attestedSuccessorJournalSha256!==sha(previous['state.json'])||
     typeof claim?.evidenceSha256!=='string'||!/^[a-f0-9]{64}$/.test(claim.evidenceSha256)||
     readback?.custodianEvidenceSha256!==claim.evidenceSha256||
     readback?.currentClaimReceiptId!==claim.currentClaimReceiptId||
     readback?.leaseFenceSha256!==sha(claim.task.lease_token)||
     readback?.leaseUntil!==claim.task.lease_until||
     readback?.claimReceiptId!==claim.originalClaimReceiptId||
     readback?.custodianReceiptId!==claim.custodianReceiptId||
     readback?.ownerReceiptId!==claim.ownerReceiptId)
    fail('RETRY_RELEASE_READBACK_MISMATCH');
  return prepareReclaimedCustody(inputs,{now,expectedClaimScope:'CST-DEV-B00106-RETRY1-NO-EFFECT'});
}
async function checkDir(p) {
  const s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==0||s.gid!==0||(s.mode&0o7777)!==0o700)
    fail('DIRECTORY_CUSTODY');
}
export async function stageRetry1Custody({previousDir=RETRY1_PREVIOUS_DIR,
  authorizedDir=RETRY1_AUTHORIZED_DIR,targetDir=RETRY1_SUCCESSOR_DIR,now=Date.now()}={}) {
  await checkDir(previousDir);await checkDir(authorizedDir);
  const previous={};const inputs={};
  for(const n of ['state.json','plan.json','owner-link-readback.json'])
    previous[n]=(await readProtectedFile(join(previousDir,n),1048576)).toString();
  for(const n of fileNames)inputs[n]=(await readProtectedFile(join(authorizedDir,n),1048576)).toString();
  const prepared=inspectRetry1CustodyBytes(inputs,previous,{now});
  await verifyFrozenSource(prepared.plan);
  // Stage new custody only after the FIRST successor and source bytes match.
  // The generic materializer checks all receipts, hash bindings and source again.
  const out=await materializeReclaimedCustody({
    originalDir:authorizedDir,targetDir,owner:{uid:0,gid:0},now,
    expectedClaimScope:'CST-DEV-B00106-RETRY1-NO-EFFECT'
  });
  for(const n of ['state.json','plan.json','owner-link-readback.json']) {
    const check=await readProtectedFile(join(previousDir,n),1048576);
    if(sha(check)!==sha(previous[n]))fail('PREVIOUS_CHANGED_AFTER_STAGE');
  }
  return {kind:'B00106_RETRY1_CUSTODY_STAGED',bridgeJobId:B,originalPreserved:true,
    firstSuccessorPreserved:true,workerInvocations:0,claimsIssued:0,ackIssued:0,
    lineageSha256:out.lineageSha256};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    if(process.platform!=='linux'||process.getuid?.()!==0||
      process.argv.length!==3||process.argv[2]!=='stage-approved-once'||
      process.env.AI_TASK_DEV_B00106_RETRY1_ROOT_EXECUTE!=='true')
      fail('ROOT_EXECUTION_DISABLED');
    console.log(JSON.stringify(await stageRetry1Custody()));
  }catch(e){
    console.error(JSON.stringify({status:'B00106_RETRY1_CUSTODY_BLOCKED',
      error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_RETRY1_RECONCILIATION_REQUIRED'}));
    process.exitCode=2;
  }
}
