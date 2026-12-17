#!/usr/bin/env node
// One scoped, reviewed journal reconciliation. No dispatch POST, worker, database write or ACK.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {readFile,open} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join,resolve} from 'node:path';

export const FILES=Object.freeze({
  plan:'plan.json',state:'state.json',owner:'owner-link-readback.json',
  release:'dispatch-reconciliation.release.json',db:'dispatch-reconciliation-readback.json',
  intent:'dispatch-reconciliation.intent.json',before:'dispatch-reconciliation-before.json',
  evidence:'dispatch-reconciliation-evidence.json',receipt:'dispatch-reconciliation-receipt.json',
});
const ROOT='/etc/ai-task/b00106-openai-solution';
const FROZEN='/opt/ai-task-b00106-source-20261203';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const BATCH='cca69bba-0582-474b-aec8-1c478afbf09e',JOB='B001-06',BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const FIXED_CONFIG={"releaseId":"b00106-dev-20261203-pr286","sourceCommit":"3f4fd7d8bdfd9254e987b462eb93dc56da718299","provider":"openai","model":"gpt-6-astra","node":"C:\\Users\\user\\AppData\\Local\\OpenClaw\\deps\\node24-compatible\\node-v24.22.1-win-x64\\node.exe"};
const OWNED=['scripts/dev/b00106-dispatch-delivery-reconcile.mjs','scripts/dev/b00106-dispatch-delivery-reconcile.test.mjs','docs/ops/b00106-dispatch-delivery-reconciliation.md'];
const FROZEN_IMPORTS=['artifacts/api-server/src/lib/b00106-openai-solution.mjs','scripts/dev/b00106-qa-operation.mjs','scripts/dev/b00106-openai-solution-worker.mjs',
  'scripts/dev/b00106-openai-solution-orchestration.mjs','scripts/dev/b00106-openai-solution-cli.mjs',
  'artifacts/api-server/src/routes/b00106-openai-solution.ts','artifacts/api-server/src/routes/job-bridge.ts','artifacts/api-server/src/routes/autonomous-batches.ts',
  'scripts/dev/b00105-initial-cli.mjs','scripts/dev/b00105-initial-orchestration.mjs',
  'artifacts/api-server/src/lib/b00105-failed-recovery.mjs','artifacts/api-server/src/lib/b00104-worker-evidence.mjs'];
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=suffix=>{throw Error('B00106_DISPATCH_RECONCILE_'+suffix);};
export function canonicalJson(v){
  if(Array.isArray(v))return '['+v.map(canonicalJson).join(',')+']';
  if(object(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonicalJson(v[k])).join(',')+'}';
  return JSON.stringify(v);
}
export const sha256=v=>createHash('sha256').update(Buffer.isBuffer(v)||typeof v==='string'?v:canonicalJson(v)).digest('hex');
const bytes=v=>Buffer.from(canonicalJson(v)+'\n');
const equal=(a,b)=>canonicalJson(a)===canonicalJson(b);
const expectedExternal=p=>'batch:'+p.scope.batchId+':job:'+p.scope.jobKey;
const queuePath=p=>'/api/bridge/dev/openclaw-batch-queue?batchId='+p.scope.batchId;
const preflightPath=p=>'/api/bridge/dev/batches/'+p.scope.batchId+'/jobs/'+p.scope.jobKey+'/openai-solution-preflight';
function freshness(value,now,maximum=120000){
  if(!date(value)||Date.parse(value)>now+5000||now-Date.parse(value)>maximum)fail('STALE_READBACK');
}
function scope(value,p){if(!equal(value,p.scope))fail('SCOPE_MISMATCH');}
function releaseGuard(r,p,now){
  if(!object(r)||r.kind!=='B00106_DISPATCH_RECONCILIATION_RELEASE'||r.version!==1||
    r.authorization!=='ROOT_REVIEWED_DISPATCH_ADOPTION_ONLY'||r.sourceCommit!==p.config.sourceCommit||
    r.helperCommit!==p.helperCommit||r.helperSha256!==p.helperSha256||r.beforeJournalSha256!==p.beforeJournalSha256||
    r.ownerLinkSha256!==p.ownerLinkSha256||!hex(r.planSha256)||!hex(r.dbReadbackSha256))fail('RELEASE_INVALID');
  scope(r.scope,p);
  if(!date(r.issuedAt)||!date(r.expiresAt)||Date.parse(r.issuedAt)>now+5000||Date.parse(r.expiresAt)<=now||
    Date.parse(r.expiresAt)<=Date.parse(r.issuedAt)||Date.parse(r.expiresAt)-Date.parse(r.issuedAt)>300000)fail('RELEASE_EXPIRED');
}
function journalGuard(j,p,now){
  if(!object(j)||Object.keys(j).sort().join('|')!=='planHash|steps|version'||j.version!==1||j.planHash!==p.planHash||
    !object(j.steps)||Object.keys(j.steps).sort().join('|')!=='dispatch-claim|register')fail('JOURNAL_INVALID');
  const registration=j.steps.register,claim=j.steps['dispatch-claim'];
  for(const e of [registration,claim]){
    if(!object(e)||e.intent!==true||!hex(e.inputHash)||!date(e.requestedAt)||Date.parse(e.requestedAt)>now+5000||
      Object.keys(e).some(k=>!['intent','inputHash','requestedAt','result','error'].includes(k)))fail('JOURNAL_INVALID');
  }
  const task=registration.result?.task;
  if(registration.error!==undefined||registration.inputHash!==sha256({externalId:expectedExternal(p)})||
    registration.result?.accepted!==true||task?.id!==p.scope.bridgeJobId||task?.source!=='OPENCLAW'||
    task?.external_id!==expectedExternal(p)||task?.status!=='QUEUED')fail('REGISTRATION_INVALID');
  if(claim.inputHash!==sha256(p.scope)||claim.error!=='B00106_HTTP_409'||Object.hasOwn(claim,'result')||
    Date.parse(registration.requestedAt)>Date.parse(claim.requestedAt))fail('FAILED_INTENT_REQUIRED');
}
function staticReadbackGuard({owner,db,journal},p,now){
  for(const [k,v] of Object.entries({batchId:p.scope.batchId,jobKey:p.scope.jobKey,bridgeJobId:p.scope.bridgeJobId,callbackId:p.scope.callbackId,status:'PENDING'})){
    if(owner?.[k]!==v)fail('OWNER_LINK_MISMATCH');
  }
  if(!object(db)||db.kind!=='B00106_DISPATCH_DELIVERY_READBACK'||db.version!==1||
    db.verifier!=='cst-dev-independent-source-verifier')fail('DATABASE_READBACK_INVALID');
  scope(db.scope,p);freshness(db.observedAt,now);
  const b=db.batch,j=db.bridge,o=db.outbox;
  if(b?.status!=='PENDING'||b.evidenceCount!==0||b.bridgeJobId!==p.scope.bridgeJobId||b.callbackId!==p.scope.callbackId||
    j?.id!==p.scope.bridgeJobId||j.source!=='OPENCLAW'||j.externalId!==expectedExternal(p)||j.status!=='QUEUED'||
    j.owner!==null||j.leasePresent!==false||j.leaseUntil!==null||j.callbackId!==null||
    j.callbackReceivedAt!==null||j.resultVerifiedAt!==null)fail('WORK_ALREADY_STARTED');
  if(o?.status!=='DELIVERED'||o.triggerJobKey!=='B001-05'||o.leasePresent!==true||o.leaseUntil!==null||
    !date(o.createdAt)||!date(o.deliveredAt)||Date.parse(o.deliveredAt)<Date.parse(o.createdAt)||
    Date.parse(o.deliveredAt)>Date.parse(journal.steps['dispatch-claim'].requestedAt)||
    Date.parse(o.deliveredAt)>Date.parse(db.observedAt))fail('DELIVERY_NOT_PROVEN');
  if(!Array.isArray(db.receipts)||db.receipts.length!==1||db.receipts[0]?.kind!=='JOB_CREATED'||
    db.receipts[0].sender!=='OPENCLAW'||!date(db.receipts[0].receivedAt)||
    Date.parse(db.receipts[0].receivedAt)!==Date.parse(j.createdAt)||
    !/^[a-f0-9-]{36}$/i.test(db.receipts[0].id??''))fail('UNEXPECTED_RECEIPTS');
}
function liveReadbackGuard(queue,preflight,p){
  const jobs=queue?.jobs;
  if(!Array.isArray(jobs)||jobs.length!==1||jobs[0]?.id!==p.scope.bridgeJobId||
    jobs[0].external_id!==expectedExternal(p)||jobs[0].status!=='QUEUED')fail('QUEUE_MISMATCH');
  if(!object(preflight)||preflight.scope!=='CST-DEV-B00106-OPENAI-SOLUTION'||
    Object.entries(p.scope).some(([k,v])=>preflight[k]!==v)||!equal(preflight.config,p.config)||
    preflight.workerId!=='gpt02-dev'||preflight.batchStatus!=='PENDING'||preflight.bridgeStatus!=='QUEUED'||
    preflight.leaseExpiresAt!==null||preflight.callbackRecorded!==false||preflight.receiverVerified!==false||
    preflight.recoveryEligible!==false||!object(preflight.proofs)||Object.keys(preflight.proofs).length!==0)fail('PREFLIGHT_MISMATCH');
}
async function readEntry(deps,name,required=true){
  let e;try{e=await deps.read(name);}catch{fail('PROTECTED_READ_FAILED');}
  if(!object(e)||typeof e.found!=='boolean'||(e.found?Object.keys(e).sort().join('|')!=='bytes|found':Object.keys(e).join('|')!=='found'))fail('READ_ENTRY_INVALID');
  if(!e.found){if(required)fail('REQUIRED_FILE_MISSING');return null;}
  if(!Buffer.isBuffer(e.bytes)||e.bytes.length>1048576||!Buffer.from(e.bytes.toString('utf8')).equals(e.bytes))fail('PROTECTED_BYTES_INVALID');
  return e.bytes;
}
function parse(b){try{const v=JSON.parse(b.toString('utf8'));if(!object(v))fail('JSON_OBJECT_REQUIRED');return v;}catch{fail('INVALID_JSON');}}

export async function reconcileDeliveredDispatch(deps,pins){
  try{return await deps.withLock(async()=>{
    for(const name of [FILES.intent,FILES.before,FILES.evidence,FILES.receipt]){
      if(await readEntry(deps,name,false)!==null)fail('ALREADY_ATTEMPTED');
    }
    const raw={};
    for(const [key,name] of Object.entries(FILES))if(['plan','state','owner','release','db'].includes(key))raw[key]=await readEntry(deps,name);
    const plan=parse(raw.plan),journal=parse(raw.state),owner=parse(raw.owner),release=parse(raw.release),db=parse(raw.db);
    releaseGuard(release,pins,deps.now());
    if(sha256(raw.state)!==pins.beforeJournalSha256||sha256(raw.owner)!==release.ownerLinkSha256||
      sha256(raw.plan)!==release.planSha256||sha256(raw.db)!==release.dbReadbackSha256)fail('INPUT_BYTES_CHANGED');
    if(!equal(plan.config,pins.config))fail('CONFIG_MISMATCH');
    journalGuard(journal,pins,deps.now());
    staticReadbackGuard({owner,db,journal},pins,deps.now());
    await deps.assertRuntime(plan,release);
    let queue,preflight;
    try{queue=await deps.get(queuePath(pins));preflight=await deps.get(preflightPath(pins));}catch{fail('READ_ONLY_TRANSPORT_FAILED');}
    liveReadbackGuard(queue,preflight,pins);
    releaseGuard(release,pins,deps.now());freshness(db.observedAt,deps.now());
    const at=new Date(deps.now()).toISOString();
    const proof={kind:'B00106_DISPATCH_DELIVERY_RECONCILIATION',version:1,scope:pins.scope,
      sourceCommit:pins.config.sourceCommit,helperCommit:pins.helperCommit,recordedAt:at,
      beforeJournalSha256:pins.beforeJournalSha256,rootReleaseSha256:sha256(raw.release),
      databaseReadbackSha256:sha256(raw.db),ownerLinkSha256:sha256(raw.owner),
      basis:'Existing authenticated queue GET joins DELIVERED outbox, exact linked OPENCLAW identity and PENDING batch row; independently checked against managed DB and B6 preflight.',
      requests:[{method:'GET',path:queuePath(pins),response:queue},{method:'GET',path:preflightPath(pins),response:preflight}],
      databaseReadback:db};
    const proofBytes=bytes(proof),proofHash=sha256(proofBytes);
    const next=structuredClone(journal);
    next.steps['dispatch-confirm']={intent:true,requestedAt:at,inputHash:sha256({kind:proof.kind,evidenceSha256:proofHash}),
      result:{confirmed:true,batchId:pins.scope.batchId,jobKey:pins.scope.jobKey,reconciled:true,
        provenance:'AUTHENTICATED_DELIVERED_QUEUE_READBACK',reconciliationEvidenceSha256:proofHash}};
    if(!equal(next.steps.register,journal.steps.register)||!equal(next.steps['dispatch-claim'],journal.steps['dispatch-claim']))fail('HISTORY_CHANGED');
    const after=bytes(next),afterHash=sha256(after);
    await deps.writeExclusive(FILES.intent,bytes({kind:'B00106_DISPATCH_RECONCILIATION_ONCE_INTENT',version:1,scope:pins.scope,
      requestedAt:at,beforeJournalSha256:pins.beforeJournalSha256,afterJournalSha256:afterHash,evidenceSha256:proofHash,rootReleaseSha256:sha256(raw.release)}));
    await deps.writeExclusive(FILES.before,raw.state);
    await deps.writeExclusive(FILES.evidence,proofBytes);
    await deps.writeState(after,pins.beforeJournalSha256);
    if(sha256(await readEntry(deps,FILES.state))!==afterHash)fail('AFTER_JOURNAL_MISMATCH');
    const receipt={kind:'B00106_DISPATCH_RECONCILIATION_RECEIPT',version:1,scope:pins.scope,recordedAt:at,
      status:'DELIVERED_ADOPTED_FROM_READBACK',beforeJournalSha256:pins.beforeJournalSha256,afterJournalSha256:afterHash,
      evidenceSha256:proofHash,originalClaimErrorPreserved:true,httpMutationSent:false,workerClaimed:false};
    await deps.writeExclusive(FILES.receipt,bytes(receipt));
    return receipt;
  });}catch(e){if(/^B00106_DISPATCH_RECONCILE_[A-Z0-9_]+$/.test(e?.message??''))throw e;fail('FAILED_RECONCILE_MANUALLY');}
}

async function main(args,env){
  if(args.length!==1||args[0]!=='--reconcile-approved-once'||env.AI_TASK_DEV_B00106_RECONCILE_EXECUTE!=='true')fail('EXECUTION_DISABLED');
  if(process.platform!=='linux'||process.getuid?.()!==0)fail('VPS_ROOT_REQUIRED');
  const self=fileURLToPath(import.meta.url),checkout=resolve(dirname(self),'../..');
  const git=(args,encoding='utf8')=>execFileSync('git',args,{cwd:checkout,encoding,stdio:['ignore','pipe','ignore'],timeout:10000});
  const helperCommit=git(['rev-parse','HEAD']).trim(),helperBytes=await readFile(self);
  if(!/^[a-f0-9]{40}$/.test(helperCommit)||git(['status','--porcelain','--untracked-files=no']).trim())fail('CLEAN_HELPER_SOURCE_REQUIRED');
  if(git(['ls-files','--error-unmatch','--',...OWNED]).trim().split('\n').sort().join('|')!==[...OWNED].sort().join('|'))fail('TRACKED_HELPER_REQUIRED');
  for(const path of OWNED)if(!Buffer.from(git(['show','HEAD:'+path],null)).equals(await readFile(join(checkout,path))))fail('HELPER_BYTES_CHANGED');
  const frozenGit=(args,encoding='utf8')=>execFileSync('git',args,{cwd:FROZEN,encoding,stdio:['ignore','pipe','ignore'],timeout:10000});
  if(frozenGit(['rev-parse','HEAD']).trim()!==SOURCE||frozenGit(['status','--porcelain','--untracked-files=no']).trim())fail('FROZEN_SOURCE_CHANGED');
  if(frozenGit(['ls-files','--error-unmatch','--',...FROZEN_IMPORTS]).trim().split('\n').sort().join('|')!==[...FROZEN_IMPORTS].sort().join('|'))fail('FROZEN_IMPORT_UNTRACKED');
  for(const path of FROZEN_IMPORTS)if(!Buffer.from(frozenGit(['show',SOURCE+':'+path],null)).equals(await readFile(join(FROZEN,path))))fail('FROZEN_IMPORT_BYTES_CHANGED');
  const {readProtectedFile,openPrivateStore}=await import(pathToFileURL(join(FROZEN,'scripts/dev/b00105-initial-cli.mjs')));
  const {assertSource,selectEnvironment}=await import(pathToFileURL(join(FROZEN,'scripts/dev/b00106-openai-solution-cli.mjs')));
  const {producerClient,sourcePlan}=await import(pathToFileURL(join(FROZEN,'scripts/dev/b00106-openai-solution-orchestration.mjs')));
  const {b006Admission}=await import(pathToFileURL(join(FROZEN,'artifacts/api-server/src/lib/b00106-openai-solution.mjs')));
  const store=await openPrivateStore(ROOT);
  const pins={scope:{batchId:BATCH,jobKey:JOB,bridgeJobId:BRIDGE,callbackId:'b00106-owner-'+BRIDGE,operationId:BRIDGE},
    config:FIXED_CONFIG,sourceCommit:SOURCE,helperCommit,helperSha256:sha256(helperBytes),
    beforeJournalSha256:'c8b8c0eabb1372c9ce45c940631b03b69768d11a5aa2ad7af5c277b21f9646cf',
    ownerLinkSha256:'94d7ca3be785a3915937db5e2ba649a852c70488a31e1421fd74dc42f87ca59a',
    planHash:'bda2e03ba35aee8903cb4bf143ef6fe5e3b5ff5285bf381f3a2e65c618ed7c8a'};
  let request;
  const sync=async()=>{const d=await open(ROOT,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{await d.sync();}finally{await d.close();}};
  const read=async name=>{
    if(!Object.values(FILES).includes(name))fail('FILE_DENIED');
    try{return {found:true,bytes:Buffer.from(await readProtectedFile(join(ROOT,name)))};}
    catch(e){if(e.code==='ENOENT')return {found:false};throw e;}
  };
  const result=await reconcileDeliveredDispatch({
    withLock:store.withLock,read,now:Date.now,
    assertRuntime:async(plan,release)=>{
      await assertSource(plan.config,plan.manifest);
      if(sha256({config:plan.config,plan:sourcePlan(plan.config,plan.manifest)})!==pins.planHash)fail('PLAN_HASH_MISMATCH');
      const selected=selectEnvironment(await readProtectedFile('/etc/ai-task/development.env'),{AI_TASK_DEV_B00106_EXECUTE:'true'});
      if(!equal(b006Admission(selected),pins.config))fail('CANONICAL_CONFIG_CHANGED');
      request=producerClient(selected,{getBridgeId:async()=>BRIDGE});
    },
    get:async path=>{
      if(![queuePath(pins),preflightPath(pins)].includes(path))fail('GET_PATH_DENIED');
      return request('GET',path);
    },
    writeExclusive:async(name,data)=>{
      if(![FILES.intent,FILES.before,FILES.evidence,FILES.receipt].includes(name))fail('WRITE_PATH_DENIED');
      const fd=await open(join(ROOT,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      try{const s=await fd.stat();if(s.uid!==0||s.gid!==0||(s.mode&0o7777)!==0o600||s.nlink!==1)fail('AUDIT_FILE_CUSTODY');
        await fd.writeFile(data);await fd.sync();}finally{await fd.close();}
      await sync();
      if(!Buffer.from(await readProtectedFile(join(ROOT,name))).equals(data))fail('AUDIT_FILE_READBACK');
    },
    writeState:async(data,beforeHash)=>{
      const current=await read(FILES.state);if(!current.found||sha256(current.bytes)!==beforeHash)fail('JOURNAL_RACE');
      await store.writeState(parse(data));
    },
  },pins);
  return result;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2),process.env).then(v=>console.log(canonicalJson(v))).catch(e=>{
    console.error(/^B00106_DISPATCH_RECONCILE_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_DISPATCH_RECONCILE_FAILED_RECONCILE_MANUALLY');process.exitCode=1;
  });
}
