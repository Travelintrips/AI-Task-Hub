// Root-only, incident-specific reconciliation of the committed R11 receipt.
// No reservation, claim, execution, ACK or database write in this operator.
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readProtectedFile,openPrivateStore} from './b00105-initial-cli.mjs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
const ROOT='/etc/ai-task/b00106-successor-activation/coordinator/6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
const prior='a3195ca885d0408ff6f5fa3597463c710c4828ab';
const spec=Object.freeze({kind:'CST_DEV_B00106_R11_CONSUMED_CONTINUATION_V1',
 reservationReceiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',
 reservationSha256:'7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63',
 refreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',
 journalSha256:'fee28562990481c8d0e28490a47f1211a6b0b2757b52b0e41d1d8d264893b759'});
const deny=x=>{throw Error('B00106_R11_RECONCILE_'+x)};
const exact=(a,b)=>canonicalJson(a)===canonicalJson(b);
const expected=Object.freeze({kind:'B00106_REPLACEMENT_RESERVED',successorId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',
 receiptId:spec.reservationReceiptId,reservationSha256:spec.reservationSha256,refreshProofSha256:spec.refreshProofSha256,
 independentReservationVerified:true,independentRefreshLedgerVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false,fixtureOnly:false});
const journal=Object.freeze({version:1,planHash:'2f9fdfb1d43dcbf4cb5b2d22b730f98a65e0d66eb914cd5f6accc375922bd7b2',steps:{reserve:{
 intent:true,inputHash:'1500faa0f944668062ad7e5f082dc162650f2d1468d1a11c637486c449f434c7',requestedAt:'2026-12-22T10:58:23.266Z',
 error:'B00106_SUCCESSOR_COORDINATOR_HTTP_503'}}});
export function reconcileR11Journal(raw,receipt){
 if(evidenceHash(raw)!==spec.journalSha256||!exact(JSON.parse(raw),journal)||!exact(receipt,expected))deny('EXACT_CONSUMED_RECEIPT_REQUIRED');
 const copy=JSON.parse(raw);copy.steps.reserve.result=receipt;delete copy.steps.reserve.error;return copy;
}
const git=(args)=>execFileSync('git',args,{cwd:fileURLToPath(new URL('../../',import.meta.url)),timeout:10000,stdio:['ignore','pipe','ignore']}).toString().trim();
async function run(args){
 if(args.length!==1||args[0]!=='reconcile-only'||process.platform!=='linux'||process.geteuid?.()!==0||
 process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||process.env.NODE_TEST_CONTEXT!==undefined)deny('ROOT_ONLY');
 const head=git(['rev-parse','HEAD']);
 if(!/^[a-f0-9]{40}$/.test(head)||head===prior||git(['status','--porcelain=v1','--untracked-files=no']))deny('REVIEWED_SOURCE');
 const release=JSON.parse(await readProtectedFile('/etc/ai-task/dev-independent-release/release-'+head+'/release.json',65536));
 if(release.kind!=='CST_DEV_INDEPENDENT_HOLD_RELEASE'||release.environment!=='CST-DEV'||release.mergeSha!==head||
 release.priorMergeSha!==prior||!exact(release.b00106ConsumedContinuation,spec)||
 release.b00106RefreshActivation?.consentPrNumber!==549||release.b00106RefreshActivation?.approvalHead!=='ef05f8ad97ce44c5ba7362e3304a5413d4d02b01'||
 [release.grantsClaim,release.grantsExecution,release.grantsAck].some(x=>x!==false))deny('RELEASE');
 await readIndependentDevHoldReview({prNumber:release.prNumber,candidateSha:release.candidateSha,expectedMergeSha:head});
 const store=await openPrivateStore(ROOT);
 return store.withLock(async()=>{
  const raw=await readProtectedFile(ROOT+'/state.json',65536);
  if(evidenceHash(raw)!==spec.journalSha256)deny('JOURNAL_CHANGED');
  const script=`import {createB00106SuccessorRuntimePorts} from './artifacts/api-server/src/lib/b00106-recovery-runtime-ports.mjs';
const e=process.env;if(e.APP_ENV!=='development'||e.B00106_SUCCESSOR_SOURCE_MERGE===e.B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA||
['AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED'].some(k=>e[k]!=='false'))throw Error('FENCE');
const r=await createB00106SuccessorRuntimePorts().readConfirmedSuccessorReservation();
console.log(JSON.stringify({sha:e.B00106_SUCCESSOR_SOURCE_MERGE,receipt:r}));`;
  const result=JSON.parse(execFileSync('docker',['exec','ai-task-development','node','--input-type=module','-e',script],
   {timeout:45000,stdio:['ignore','pipe','ignore'],maxBuffer:65536}).toString());
  if(result.sha!==head)deny('RUNTIME_SHA');
  const next=reconcileR11Journal(raw,result.receipt);
  // Preserve the exact original journal bytes in a create-once canonical
  // archive. Only the result field of its one existing intent is reconciled.
  if((await store.readEntry('r11-reserve-before-reconcile.json')).found)deny('ARCHIVE_ALREADY_PRESENT');
  await store.write('r11-reserve-before-reconcile.json',JSON.parse(raw));
  if(evidenceHash(await readProtectedFile(ROOT+'/r11-reserve-before-reconcile.json',65536))!==spec.journalSha256)deny('ARCHIVE_CHANGED');
  if(evidenceHash(await readProtectedFile(ROOT+'/state.json',65536))!==spec.journalSha256)deny('JOURNAL_CHANGED');
  await store.writeState(next);
  if(!exact(await store.readState(),next))deny('JOURNAL_READBACK');
  return {kind:'B00106_R11_RESERVE_RECONCILED_NO_NEW_WRITE',receiptId:result.receipt.receiptId,
   reservationSha256:result.receipt.reservationSha256,claim:false,execution:false,ack:false};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await run(process.argv.slice(2))))}
 catch(e){console.error(JSON.stringify({error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_R11_RECONCILE_REQUIRED'}));process.exitCode=2}
}
