// Default-inert CST-DEV B001-06 root custody adapter.
// No network, lease claim, native execution, Owner or ACK actions are performed.
import {createHash} from 'node:crypto';
import {mkdir, lstat, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {deriveReclaimOverlay} from './b00106-reclaim-overlay.mjs';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {sourcePlan} from './b00106-openai-solution-orchestration.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';

const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
export const FROZEN_REPO='/opt/ai-task-b00106-source-20261203';
export const ORIGINAL_DIR='/etc/ai-task/b00106-openai-solution';
export const RECOVERED_DIR='/etc/ai-task/b00106-reclaimed-'+BRIDGE;
const fail=code=>{throw Error('B00106_ROOT_CUSTODY_'+code);};
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join('|')===[...keys].sort().join('|');
const readJson=raw=>{try{return JSON.parse(raw);}catch{fail('MALFORMED_PROTECTED_INPUT');}};
const inputFiles=Object.freeze(['state.json','plan.json','owner-link-readback.json','reclaim-claim-receipt.json','reclaim-server-readback.json','reclaim-root-release.json']);

// Pure validation first. Does not infer authorization from untrusted JSON fields.
// The separately reviewed root release binds exact bytes of every external receipt.
export function prepareReclaimedCustody(inputs,{now=Date.now(),expectedClaimScope='CST-DEV-B00106-NO-EFFECT-RECOVERY'}={}) {
  if(!exact(inputs,inputFiles))fail('INCOMPLETE_INPUT_SET');
  for(const name of inputFiles)if(typeof inputs[name]!=='string'||Buffer.byteLength(inputs[name])>1048576)fail('UNBOUNDED_INPUT');
  const original=readJson(inputs['state.json']);
  const plan=readJson(inputs['plan.json']);
  const owner=readJson(inputs['owner-link-readback.json']);
  const claim=readJson(inputs['reclaim-claim-receipt.json']);
  const readback=readJson(inputs['reclaim-server-readback.json']);
  const release=readJson(inputs['reclaim-root-release.json']);
  for(const name of ['reclaim-claim-receipt.json','reclaim-server-readback.json','reclaim-root-release.json']){
    if(inputs[name]!==canonicalJson(readJson(inputs[name]))+'\n')fail('NONCANONICAL_RECEIPT_BYTES');
  }
  const required=['kind','bridgeId','sourceCommit','originalClaimReceiptId','custodianReceiptId','ownerReceiptId',
    'newLeaseFenceSha256','originalJournalSha256','claimSha256','readbackSha256','planSha256','ownerLinkSha256','issuedAt','expiresAt'];
  if(!exact(release,required)||release.kind!=='B00106_ROOT_RECLAIM_OVERLAY_RELEASE'||
    release.bridgeId!==BRIDGE||release.sourceCommit!==SOURCE)fail('ROOT_RELEASE_INVALID');
  if(release.originalJournalSha256!==sha(inputs['state.json'])||
     release.claimSha256!==sha(inputs['reclaim-claim-receipt.json'])||
     release.readbackSha256!==sha(inputs['reclaim-server-readback.json'])||
     release.planSha256!==sha(inputs['plan.json'])||
     release.ownerLinkSha256!==sha(inputs['owner-link-readback.json']))fail('ROOT_RELEASE_BYTES_MISMATCH');
  const issued=Date.parse(release.issuedAt),until=Date.parse(release.expiresAt);
  if(!Number.isFinite(now)||!Number.isFinite(issued)||!Number.isFinite(until)||
     issued>now+5000||now-issued>120000||until<=now||until-issued>300000)fail('ROOT_RELEASE_EXPIRED');
  if(owner.batchId!=='cca69bba-0582-474b-aec8-1c478afbf09e'||owner.jobKey!=='B001-06'||
     owner.status!=='PENDING'||owner.bridgeJobId!==BRIDGE||owner.callbackId!=='b00106-owner-'+BRIDGE)fail('OWNER_LINK_CHANGED');
  if(plan?.config?.sourceCommit!==SOURCE||plan?.manifest?.sourceCommit!==SOURCE)fail('SOURCE_CONFIG_CHANGED');
  sourcePlan(plan.config,plan.manifest);
  if(claim?.task?.id!==BRIDGE||claim?.reclaim!==true||claim?.accepted!==true||
     release.newLeaseFenceSha256!==sha(claim.task.lease_token??'')||
     readback?.bridgeId!==BRIDGE||readback?.sourceCommit!==SOURCE)fail('CLAIM_CHANGED');
  const derived=deriveReclaimOverlay({original,claim,readback,rootRelease:release},now,{expectedClaimScope});
  if(derived.originalJournalUnchanged!==true||derived.workerInvocations!==0||derived.claimsIssued!==0||derived.dbMutations!==0)fail('OVERLAY_EFFECTS_DENIED');
  return {overlay:derived.overlayState,lineage:derived.lineage,plan,owner,releaseMeta:{kind:release.kind,
    originalJournalSha256:release.originalJournalSha256,claimSha256:release.claimSha256,
    readbackSha256:release.readbackSha256,newLeaseFenceSha256:release.newLeaseFenceSha256,
    expiresAt:release.expiresAt},initialHistorySha256:sha(inputs['state.json'])};
}

// Verify actual immutable source bytes before storing a new successor.
// Neither the root release nor a manifest alone is treated as proof of source.
export async function verifyFrozenSource(plan,{sourceRoot=FROZEN_REPO}={}) {
  try {
    const head=execFileSync('git',['-C',sourceRoot,'rev-parse','HEAD'],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();
    const changed=execFileSync('git',['-C',sourceRoot,'status','--porcelain=v1','--untracked-files=all'],{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();
    if(head!==SOURCE||changed)fail('FROZEN_SOURCE_UNTRUSTED');
    for(const item of plan.manifest.files){
      if(!/^(artifacts\/api-server\/src\/lib\/b00106-openai-solution\.mjs|scripts\/dev\/b00106-(qa-operation|openai-solution-worker)\.mjs)$/.test(item.path))fail('SOURCE_PATH_UNTRUSTED');
      const actual=await readFile(join(sourceRoot,item.path));
      if(sha(actual)!==item.sha256)fail('FROZEN_SOURCE_MISMATCH');
    }
  }catch(error){if(/^B00106_ROOT_CUSTODY_/.test(error?.message??''))throw error;fail('FROZEN_SOURCE_UNVERIFIED');}
}

// Only stores a candidate after two signed-in principals and a root-reviewed release
// have already established the exact new claim. Never reads the live producer token.
export async function materializeReclaimedCustody({originalDir=ORIGINAL_DIR,targetDir=RECOVERED_DIR,
  owner={uid:0,gid:0},now=Date.now(),checkSource=verifyFrozenSource,
  expectedClaimScope='CST-DEV-B00106-NO-EFFECT-RECOVERY'}={}) {
  const parent=await lstat(originalDir);
  if(!parent.isDirectory()||parent.isSymbolicLink()||parent.uid!==owner.uid||parent.gid!==owner.gid||
    (parent.mode&0o7777)!==0o700)fail('ORIGINAL_DIR_UNTRUSTED');
  const inputs={};
  for(const name of inputFiles)inputs[name]=await readProtectedFile(join(originalDir,name),1048576,owner);
  const prepared=prepareReclaimedCustody(inputs,{now,expectedClaimScope});
  await checkSource(prepared.plan);
  // Race guard: do not mutate live history if any input changed during preparation.
  for(const name of inputFiles){
    const again=await readProtectedFile(join(originalDir,name),1048576,owner);
    if(sha(again)!==sha(inputs[name]))fail('INPUT_CHANGED');
  }
  // No overwrite/retry of an existing successor directory, including partial ones.
  try{await mkdir(targetDir,{mode:0o700});}catch(error){
    if(error?.code==='EEXIST')fail('SUCCESSOR_ALREADY_EXISTS');throw error;
  }
  const target=await lstat(targetDir);
  if(!target.isDirectory()||target.isSymbolicLink()||target.uid!==owner.uid||target.gid!==owner.gid||
    (target.mode&0o7777)!==0o700)fail('SUCCESSOR_DIR_UNTRUSTED');
  const store=await openPrivateStore(targetDir,{owner});
  await store.write('plan.json',prepared.plan);
  await store.write('owner-link-readback.json',prepared.owner);
  await store.write('reclaim-lineage.json',prepared.lineage);
  await store.write('reclaim-claim-receipt.json',readJson(inputs['reclaim-claim-receipt.json']));
  await store.write('reclaim-server-readback.json',readJson(inputs['reclaim-server-readback.json']));
  await store.write('reclaim-root-release.json',readJson(inputs['reclaim-root-release.json']));
  await store.write('root-release-metadata.json',prepared.releaseMeta);
  await store.writeState(prepared.overlay);
  const originalAfter=await readProtectedFile(join(originalDir,'state.json'),1048576,owner);
  if(sha(originalAfter)!==prepared.initialHistorySha256)fail('ORIGINAL_CHANGED_AFTER_MATERIALIZATION');
  const state=await store.readState();
  if(canonicalJson(state)!==canonicalJson(prepared.overlay))fail('SUCCESSOR_READBACK_MISMATCH');
  // No secret claim token, credential, or proof bytes in CLI output.
  return {kind:'B00106_RECLAIMED_STATE_STAGED_ONLY',bridgeJobId:BRIDGE,
    originalJournalSha256:prepared.initialHistorySha256,newFenceSha256:prepared.releaseMeta.newLeaseFenceSha256,
    lineageSha256:sha(canonicalJson(prepared.lineage)+'\n'),workerInvocations:0,claimsIssued:0,ackIssued:0};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    if(process.argv.length!==3||process.argv[2]!=='materialize-approved-once'||
       process.platform!=='linux'||process.getuid?.()!==0||
       process.env.AI_TASK_DEV_B00106_ROOT_CUSTODY_EXECUTE!=='true')fail('EXECUTION_NOT_AUTHORIZED');
    console.log(JSON.stringify(await materializeReclaimedCustody()));
  }catch(error){
    console.error(JSON.stringify({status:'B00106_ROOT_CUSTODY_BLOCKED',
      error:/^B00106_ROOT_CUSTODY_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_ROOT_CUSTODY_IO_RECONCILE'}));
    process.exitCode=2;
  }
}
