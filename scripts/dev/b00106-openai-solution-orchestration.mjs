// Exact B006 coordinator, with injected authenticated transport and native DELL adapters.
// Importing this file does not execute a worker, read credentials, or mutate anything.
import {B006_BATCH,B006_JOB,B006_WORKER,B006_SOURCE,B006_ACTIONS,B006_SCENARIO,B006_INPUT,B006_JSON,
  b006Admission,scopeFor,releaseContext,b006Command,artifactPath,evidenceHash,canonicalJson,
  parseInitialFailure,parseSolver,parseExecution,findProof,B006_RETIRED_OPERATION} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

export const B006_INTERNAL_BASE='http://127.0.0.1:18181';
export const B006_EXTERNAL_ID='batch:'+B006_BATCH+':job:'+B006_JOB;
export const B006_SOURCE_FILES=Object.freeze(['artifacts/api-server/src/lib/b00106-openai-solution.mjs','scripts/dev/b00106-qa-operation.mjs','scripts/dev/b00106-openai-solution-worker.mjs']);
export const B006_TIMEOUTS=Object.freeze({initial:300,solve:240,execute:300});
export const B006_MINIMUM_SECONDS=Object.freeze({initial:360,solve:300,execute:360});
export const B006_ENQUEUE_SQL="SELECT public.autonomous_batch_enqueue_verified_successor('"+B006_BATCH+"'::uuid,'B001-05','B001-06') AS enqueued;";
const prefix='/api/bridge/dev/batches/'+B006_BATCH+'/jobs/'+B006_JOB;
const COMMIT=/^[a-f0-9]{40}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=code=>{throw Error(code);};
export function sourceManifest(sourceCommit,files) {
  if(!COMMIT.test(sourceCommit??'')||!files||Object.keys(files).sort().join('|')!==[...B006_SOURCE_FILES].sort().join('|'))fail('B00106_EXACT_SOURCE_FILES_REQUIRED');
  return {kind:'B00106_SOURCE_MANIFEST',sourceCommit,files:B006_SOURCE_FILES.map(path=>({path,sha256:evidenceHash(files[path])}))};
}
export function sourcePlan(config,manifest) {
  if(!COMMIT.test(config?.sourceCommit??'')||manifest?.kind!=='B00106_SOURCE_MANIFEST'||manifest.sourceCommit!==config.sourceCommit||
      !Array.isArray(manifest.files)||manifest.files.length!==B006_SOURCE_FILES.length||
      manifest.files.some((f,i)=>f.path!==B006_SOURCE_FILES[i]||!/^[a-f0-9]{64}$/.test(f.sha256??'')||Object.keys(f).sort().join('|')!=='path|sha256'))fail('B00106_SOURCE_MANIFEST_REQUIRED');
  return {sourceRoot:B006_SOURCE+config.sourceCommit,manifestPath:B006_SOURCE+config.sourceCommit+'\\source-manifest.json',manifest,
    manifestSha256:evidenceHash(canonicalJson(manifest)+'\n')};
}
export function assertBudget(task,phase,now=Date.now()) {
  const remaining=Date.parse(task?.lease_until)-now;
  if(!B006_MINIMUM_SECONDS[phase]||!Number.isFinite(remaining)||remaining<B006_MINIMUM_SECONDS[phase]*1000)fail('B00106_INSUFFICIENT_LEASE_BUDGET_RECONCILE');
}
export function workerInstruction({config,manifest,scope,phase,task,failureProof,solutionProof,successorReservation,now=Date.now()}) {
  if(successorReservation!==undefined){
   const r=successorReservation;
   if(!r||Object.keys(r).sort().join('|')!=='parentBridgeId|reservationSha256|successorId'||
    r.parentBridgeId!==B006_RETIRED_OPERATION||r.successorId!==scope.operationId||
    r.successorId.toLowerCase()===B006_RETIRED_OPERATION||!/^[a-f0-9]{64}$/.test(r.reservationSha256??''))
    fail('B00106_SUCCESSOR_SESSION_BINDING_REQUIRED');
  }
  assertBudget(task,phase,now);
  const release=releaseContext({scope,phase,config,task,issuedAt:new Date(now).toISOString(),now}),plan=sourcePlan(config,manifest);
  const command=phase==='solve'?null:b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase});
  if(phase!=='initial'&&!['B00106_FAILURE_PROOF',
      'B00106_POSTNATIVE_FAILURE_PROOF'].includes(failureProof?.kind))
    fail('B00106_FAILURE_CONTEXT_REQUIRED');
  if(phase!=='initial'&&failureProof.kind==='B00106_POSTNATIVE_FAILURE_PROOF'&&
    (!UUID.test(failureProof.generationId??'')||
     failureProof.originalNativeRunId!==POSTNATIVE_RUN||
     !/^[a-f0-9]{64}$/.test(failureProof.anchorSha256??'')||
     failureProof.native?.kind!=='B00106_SIGNED_NATIVE_RUN_REFERENCE'||
     !UUID.test(failureProof.native?.runId??'')||
     failureProof.report?.kind!=='B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT'||
     failureProof.report?.inputSha256!==evidenceHash(B006_INPUT)||
     failureProof.report?.failureCode!=='JSON_PARSE_ERROR'||
     !/^[a-f0-9]{64}$/.test(failureProof.proofHash??'')||
     failureProof.sourceCommit!==config.sourceCommit))
    fail('B00106_SIGNED_POSTNATIVE_FAILURE_CONTEXT_REQUIRED');
  if(phase==='execute'&&solutionProof?.kind!=='B00106_SOLUTION_PROOF')fail('B00106_SOLUTION_CONTEXT_REQUIRED');
  const base={scenarioId:B006_SCENARIO,...scope,sourceCommit:config.sourceCommit,release};
  const resultContract=phase==='initial'?{kind:'B00106_FAILED_ATTEMPT',outcome:'FAILED',...base,command,commandHash:evidenceHash(command),exitCode:65,failureCode:'JSON_PARSE_ERROR',inputSha256:evidenceHash(B006_INPUT),artifact:{path:artifactPath(scope,'attempt1.json'),sha256:'ACTUAL_OBSERVED_FILE_SHA256'}}:
    phase==='solve'?{kind:'B00106_SOLUTION_REPORT',outcome:'SOLUTION_READY',...base,solution:{kind:'B00106_OPENAI_SOLUTION',...scope,sourceCommit:config.sourceCommit,failureProofHash:failureProof.proofHash,inputSha256:failureProof.report.inputSha256,action:'SELECT_ONE_ALLOWED_ACTION_FROM_DIAGNOSIS',rationale:'Describe your actual diagnosis, maximum 500 characters.',expectedValidatorExitCode:0}}:
    {kind:'B00106_EXECUTION_REPORT',outcome:'PASS',...base,command,commandHash:evidenceHash(command),failureProofHash:failureProof.proofHash,solutionProofHash:solutionProof.proofHash,solutionHash:solutionProof.solutionHash,exitCode:0,inputSha256:evidenceHash(B006_INPUT),outputSha256:evidenceHash(B006_JSON),artifact:{path:artifactPath(scope,'attempt2.json'),sha256:'ACTUAL_OBSERVED_FILE_SHA256'}};
  const phaseInstructions=phase==='initial'?[
    'Jalankan hanya command yang diberikan satu kali melalui native exec. Validator harus benar-benar membaca fixture QA; laporkan exit code yang benar-benar diamati.',
    'Skenario yang diizinkan ialah kegagalan JSON.parse pada input QA. Baca attempt1.json untuk isi; gunakan artifactSha256 dan originalSha256 dari stdout command QA aktual, yang dihitung script dari byte asli (bukan hash teks read). Exit selain 65, file history yang bertentangan, atau keluaran tidak cocok berarti BLOCKED; jangan membuat bukti yang diharapkan.',
    'Berhenti setelah bukti kegagalan awal. Jangan memperbaiki input atau menghasilkan solusi pada fase ini.'
  ]:phase==='solve'?[
    'Analisis failureProof yang benar-benar tercatat dan diagnosis parser. Pilih tepat satu action dari allowedActions; jangan jalankan perbaikan pada fase solver.',
    'Keluarkan solusi terstruktur di resultContract. Jangan menambahkan executable, command, path, URL, atau action lain. Bila tidak ada solusi yang diizinkan, keluarkan outcome BLOCKED dan alasan.',
    'Tidak perlu memanggil tool hanya untuk memenuhi jumlah tool. Solusi OpenAI yang lengkap dibuktikan melalui native model provenance dan plan ini.'
  ]:[
    'Baca solution.json yang sudah dipersist coordinator. Cocokkan byteEvidence.solution.sha256 dari wrapper DELL dengan solutionProof.solutionHash; wrapper sudah memeriksa kesamaan byte asli dengan solutionProof.solutionBytes. Jangan menulis atau memperbaiki plan itu.',
    'Jalankan hanya command yang diberikan melalui native exec, sekali. Action dipilih solver; script melakukan tindakan allowlist dan menjalankan ulang validator asli.',
    'Baca attempt2.json untuk isi; gunakan originalSha256, outputSha256, solutionHash dan artifactSha256 dari stdout command QA aktual. Script menghitungnya dari byte asli; jangan hash ulang hasil tool read berupa teks. PASS hanya bila validator benar-benar exit 0, input asli tetap, output sesuai fixture, dan effectCount=1. Jangan mengubah history atau mengulang efek untuk memperbaiki laporan.'
  ];
  return {kind:'B00106_WORKER_INSTRUCTION',version:1,phase,...scope,config,release,sourcePlan:plan,command,
    openClaw:{agent:B006_WORKER,
      sessionKey:'batch-'+B006_BATCH+'-'+B006_JOB+'-'+phase+
       (successorReservation?'-successor-'+scope.operationId:failureProof?.kind==='B00106_POSTNATIVE_FAILURE_PROOF'?
        '-signed-postnative-'+failureProof.generationId:''),
      timeoutSeconds:B006_TIMEOUTS[phase]},
    allowedActions:phase==='solve'?[...B006_ACTIONS]:phase==='execute'?[solutionProof.solution.action]:['VALIDATE_QA_INPUT'],
    ...(successorReservation?{successorReservation:{...successorReservation}}:{}),
    ...(phase==='initial'?{}:{failureProof}),...(phase==='execute'?{solutionProof}:{}),resultContract,
    instructions:[
      'OTORISASI EKSEKUSI SUDAH AKTIF: coordinator VPS telah memperoleh lease resmi untuk bridge/job/phase pada releaseContext ini. Anda sudah dirilis untuk mengerjakan cakupan ini sekarang; tidak diperlukan instruksi pengguna "lanjut" atau konfirmasi baru.',
      'Identitas, releaseId, sourceCommit, fase, leaseFenceHash, issuedAt, dan leaseExpiresAt berasal dari claim aktual. Token lease privat tetap pada VPS. Jangan meminta atau membaca token itu.',
      'Desktop Commander adalah orchestrator luar. Gunakan native OpenClaw read/exec di dalam sesi gpt02-dev existing; jangan meminta konektor Desktop Commander di dalam agent.',
      'Wrapper DELL wajib membaca byte asli manifest dan seluruh source sebelum mengirim pesan ini. Cocokkan byteEvidence.kind, phase, operationId, sourceCommit, releaseHash, manifestSha256 dan setiap path/sha256 terhadap release dan sourcePlan. Jika byteEvidence hilang atau tidak cocok, BLOCKED. Jangan menghitung hash dari tool read yang mengembalikan teks; jangan menjalankan command hash tambahan, mengambil atau mengganti source.',
      'Jika waktu tersisa tidak cukup atau identitas/context berbeda, kembalikan BLOCKED untuk rekonsiliasi. Jangan renew/reset lease, mereset file/lock, atau membuat run/session/receipt ID sendiri.',
      ...phaseInstructions,
      'Kembalikan satu JSON resultContract dengan fakta terukur. Jangan menyimpulkan success dari teks instruksi. Jangan mengakses credential, producer/receiver API, database, Owner acceptance, B4/B5, job lain, PROD, Codex/provider baru, atau mengirim pesan eksternal.'
    ]};
}

export function producerClient(env,{fetchImpl=fetch,getBridgeId=async()=>null}={}) {
  if(!b006Admission(env)||env.AI_TASK_DEV_B00106_EXECUTE!=='true')fail('B00106_EXECUTION_DISABLED');
  if(typeof env.AI_TASK_BRIDGE_TOKEN!=='string'||env.AI_TASK_BRIDGE_TOKEN.length<32)fail('B00106_PRODUCER_NOT_CONFIGURED');
  return async(method,path,body)=>{
    const id=await getBridgeId(),normal=UUID.test(id??'')?'/api/bridge/jobs/'+id+'/claim':null;
    const allowed=method==='POST'&&(path==='/api/bridge/jobs'||path===normal||['dispatch-claim','dispatch-confirm','openai-solution-failure','openai-solution-claim','openai-solution-plan','openai-solution-result'].some(x=>path===prefix+'/'+x))||
      method==='GET'&&(path===prefix+'/openai-solution-preflight'||path==='/api/bridge/dev/openclaw-batch-queue?batchId='+B006_BATCH);
    if(!allowed)fail('B00106_PRODUCER_PATH_DENIED');
    let res,raw;try{res=await fetchImpl(B006_INTERNAL_BASE+path,{method,redirect:'manual',headers:{Authorization:'Bearer '+env.AI_TASK_BRIDGE_TOKEN,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});raw=await res.text();}
    catch{fail('B00106_TRANSPORT_UNCERTAIN_RECONCILE');}
    if(!res.ok)fail('B00106_HTTP_'+res.status);if(raw.length>262144)fail('B00106_RESPONSE_TOO_LARGE');
    try{return JSON.parse(raw);}catch{fail('B00106_RESPONSE_UNCERTAIN_RECONCILE');}
  };
}

export function createB006Coordinator({config,manifest,store,request,invokeWorker,observeWorker,stageSolutionFile,readSolutionFile,now=Date.now}) {
  const plan=sourcePlan(config,manifest),planHash=evidenceHash({config,plan});
  if(!store?.readEntry||!store?.writeState||!store?.withLock||typeof request!=='function')fail('B00106_DURABLE_COORDINATOR_REQUIRED');
  const scopeOf=state=>scopeFor(state.steps?.register?.result?.task?.id);
  function validateState(state) {
    const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
    const allowed=new Set(['register','dispatch-claim','dispatch-confirm','initial-claim','native-initial','failure','solution-claim','native-solve','solution','stage-solution','native-execute','result']);
    if(!object(state)||Object.keys(state).sort().join('|')!=='planHash|steps|version'||state.version!==1||state.planHash!==planHash||!object(state.steps))fail('B00106_PRIVATE_STATE_MISMATCH');
    for(const [key,entry] of Object.entries(state.steps)) {
      if(!allowed.has(key)||!object(entry)||entry.intent!==true||!/^[a-f0-9]{64}$/.test(entry.inputHash??'')||!Number.isFinite(Date.parse(entry.requestedAt))||
          Object.keys(entry).some(name=>!['intent','inputHash','requestedAt','result','error','instruction','handoff'].includes(name))||
          ('result' in entry&&!object(entry.result))||('error' in entry&&(typeof entry.error!=='string'||!/^B00106_[A-Z0-9_]+$/.test(entry.error)))||
          (key.startsWith('native-')&&(!object(entry.instruction)||evidenceHash(entry.instruction)!==entry.inputHash))||
          (!key.startsWith('native-')&&('instruction' in entry||'handoff' in entry)))fail('B00106_PRIVATE_JOURNAL_CORRUPT');
    }
  }
  async function action(work){return store.withLock(async()=>{
    const entry=await store.readEntry('state.json');
    if(!entry||typeof entry!=='object'||Array.isArray(entry)||typeof entry.found!=='boolean'||
        (entry.found?Object.keys(entry).sort().join('|')!=='found|value':Object.keys(entry).join('|')!=='found'))fail('B00106_PRIVATE_ENTRY_CONTRACT_REQUIRED');
    const state=entry.found?entry.value:{version:1,planHash,steps:{}};validateState(state);
    return work(state,async()=>{validateState(state);await store.writeState(structuredClone(state));});
  });}
  async function once(state,save,key,input,run,reconcile) {
    const hash=evidenceHash(input),old=state.steps[key];
    if(old&&old.inputHash!==hash)fail('B00106_INTENT_INPUT_MISMATCH');
    if(old?.result!==undefined)return old.result;
    if(old?.intent) {
      if(reconcile){const recovered=await reconcile();if(recovered!==null&&recovered!==undefined){state.steps[key].result=recovered;await save();return recovered;}}
      fail('B00106_UNRESOLVED_'+key.toUpperCase().replaceAll('-','_'));
    }
    state.steps[key]={inputHash:hash,intent:true,requestedAt:new Date(now()).toISOString()};await save();
    try{const result=await run();state.steps[key].result=result;await save();return result;}
    catch(error){state.steps[key].error=/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_OPERATION_UNCERTAIN_RECONCILE';await save();throw error;}
  }
  const requireResult=(state,key)=>{const r=state.steps[key]?.result;if(!r)fail('B00106_'+key.toUpperCase().replaceAll('-','_')+'_REQUIRED');return r;};
  async function reconcileProof(kind,expectedInputHash) {
    const read=await request('GET',prefix+'/openai-solution-preflight');
    const proof=read?.proofs?.[kind];if(proof?.inputHash!==expectedInputHash)return null;
    return {recorded:true,duplicate:true,status:read.bridgeStatus,proof,...(kind==='failure'?{failureReceiptId:proof.failureReceiptId}:kind==='execution'?{receiptId:proof.resultReceiptId}:{})};
  }
  function checkedClaim(response,id) {
    const task=response?.task;
    if(response?.accepted!==true||task?.id!==id||task?.owner!==B006_WORKER||task?.status!=='RUNNING'||!UUID.test(task?.lease_token??'')||!Number.isFinite(Date.parse(task?.lease_until)))fail('B00106_ACTUAL_CLAIM_RESPONSE_REQUIRED');return response;
  }
  async function nativePhase(state,save,phase,task,failure,solution) {
    if(typeof invokeWorker!=='function'||typeof observeWorker!=='function')fail('B00106_AUTHORIZED_DELL_ADAPTER_REQUIRED');
    const key='native-'+phase,existing=state.steps[key];
    const instruction=existing?.instruction??workerInstruction({config,manifest,scope:scopeOf(state),phase,task,failureProof:failure,solutionProof:solution,now:now()});
    // The immutable instruction is persisted together with the once intent before native invocation.
    const old=state.steps[key];
    if(old?.result!==undefined)return old.result;
    if(old?.intent)fail('B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE');
    assertBudget(task,phase,now());
    state.steps[key]={inputHash:evidenceHash(instruction),instruction,intent:true,requestedAt:new Date(now()).toISOString()};await save();
    try {
      const capture=await invokeWorker(instruction);
      if(capture?.pending===true){state.steps[key].handoff=capture;await save();return {pending:true,handoff:capture};}
      const observed=await observeWorker(phase,capture,instruction);
      const parsed=phase==='initial'?parseInitialFailure(observed,scopeOf(state),config):phase==='solve'?parseSolver(observed,scopeOf(state),config,failure):parseExecution(observed,scopeOf(state),config,failure,solution);
      if(parsed.report.release.releaseHash!==instruction.release.releaseHash)fail('B00106_NATIVE_RELEASE_MISMATCH');
      const result={workerRun:parsed.native,observation:observed.observation};state.steps[key].result=result;await save();return result;
    } catch(error){state.steps[key].error=/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_NATIVE_DELIVERY_UNCERTAIN_RECONCILE';await save();throw error;}
  }
  return {
    inspect:()=>action(async state=>({planHash,steps:Object.fromEntries(Object.entries(state.steps).map(([key,value])=>[key,{intent:!!value.intent,completed:value.result!==undefined,error:value.error??null}]))})),
    observe:(phase,observed)=>action(async(state,save)=>{
      if(!['initial','solve','execute'].includes(phase))fail('B00106_PHASE_INVALID');
      const entry=state.steps['native-'+phase];if(!entry?.intent)fail('B00106_NATIVE_INTENT_REQUIRED');
      const failure=phase==='initial'?null:requireResult(state,'failure').proof,solution=phase==='execute'?requireResult(state,'solution').proof:null,s=scopeOf(state);
      const parsed=phase==='initial'?parseInitialFailure(observed,s,config):phase==='solve'?parseSolver(observed,s,config,failure):parseExecution(observed,s,config,failure,solution);
      if(parsed.report.release.releaseHash!==entry.instruction.release.releaseHash)fail('B00106_NATIVE_RELEASE_MISMATCH');
      const result={workerRun:parsed.native,observation:observed.observation};
      if(entry.result!==undefined&&canonicalJson(entry.result)!==canonicalJson(result))fail('B00106_NATIVE_RECONCILIATION_CONFLICT');
      entry.result=result;delete entry.error;await save();return {observed:true,phase,runId:parsed.native.runId};
    }),
    register:()=>action((state,save)=>once(state,save,'register',{externalId:B006_EXTERNAL_ID},async()=>{
      const r=await request('POST','/api/bridge/jobs',{source:'OPENCLAW',externalId:B006_EXTERNAL_ID,idempotencyKey:B006_EXTERNAL_ID,title:'Integrasi solusi OpenAI ke OC'});
      if(r?.accepted!==true||!UUID.test(r.task?.id??'')||r.task.source!=='OPENCLAW'||r.task.external_id!==B006_EXTERNAL_ID||r.task.status!=='QUEUED')fail('B00106_REGISTRATION_RESPONSE_INVALID');return r;
    })),
    dispatch:ownerLink=>action(async(state,save)=>{
      const s=scopeOf(state);
      if(ownerLink?.batchId!==B006_BATCH||ownerLink.jobKey!==B006_JOB||ownerLink.status!=='PENDING'||ownerLink.bridgeJobId!==s.bridgeJobId||ownerLink.callbackId!==s.callbackId)fail('B00106_OWNER_LINK_READBACK_REQUIRED');
      const dispatch=await once(state,save,'dispatch-claim',s,async()=>{
        const r=await request('POST',prefix+'/dispatch-claim',{leaseSeconds:180});if(r.batchId!==B006_BATCH||r.jobKey!==B006_JOB||!UUID.test(r.leaseToken??''))fail('B00106_DISPATCH_RESPONSE_INVALID');return r;
      });
      return once(state,save,'dispatch-confirm',{...s,dispatchFenceHash:evidenceHash(dispatch.leaseToken)},async()=>{
        const r=await request('POST',prefix+'/dispatch-confirm',{leaseToken:dispatch.leaseToken});if(r?.confirmed!==true||r.batchId!==B006_BATCH||r.jobKey!==B006_JOB)fail('B00106_DISPATCH_RESPONSE_INVALID');return r;
      },async()=>{const q=await request('GET','/api/bridge/dev/openclaw-batch-queue?batchId='+B006_BATCH);return q?.jobs?.some(j=>j.id===s.bridgeJobId&&j.external_id===B006_EXTERNAL_ID)?{confirmed:true,batchId:B006_BATCH,jobKey:B006_JOB}:null;});
    }),
    initial:()=>action(async(state,save)=>{
      const s=scopeOf(state);requireResult(state,'dispatch-confirm');
      const claim=await once(state,save,'initial-claim',s,async()=>checkedClaim(await request('POST','/api/bridge/jobs/'+s.bridgeJobId+'/claim',{owner:B006_WORKER,leaseSeconds:600}),s.bridgeJobId));
      const raw=await nativePhase(state,save,'initial',claim.task);if(raw.pending)return raw;
      const parsed=parseInitialFailure(raw,s,config),body={...raw,leaseToken:claim.task.lease_token};
      const hash=evidenceHash({native:parsed.native,observation:raw.observation,leaseFenceHash:evidenceHash(claim.task.lease_token)});
      return once(state,save,'failure',{inputHash:hash},async()=>{
        const r=await request('POST',prefix+'/openai-solution-failure',body);if(r?.recorded!==true||r.proof?.inputHash!==hash)fail('B00106_FAILURE_RESPONSE_INVALID');return r;
      },()=>reconcileProof('failure',hash));
    }),
    solve:()=>action(async(state,save)=>{
      const s=scopeOf(state),failure=requireResult(state,'failure').proof;
      if(!state.steps['solution-claim']?.intent){
        const preflight=await request('GET',prefix+'/openai-solution-preflight');
        if(preflight?.proofs?.failure?.proofHash!==failure.proofHash)fail('B00106_FAILURE_READBACK_MISMATCH');
        if(preflight.recoveryEligible!==true)return {waiting:true,reason:'B00106_WAIT_FOR_NATURAL_LEASE_EXPIRY',leaseExpiresAt:preflight.leaseExpiresAt};
      }
      const claim=await once(state,save,'solution-claim',{...s,failureProofHash:failure.proofHash},async()=>{
        const r=checkedClaim(await request('POST',prefix+'/openai-solution-claim',{leaseSeconds:900}),s.bridgeJobId);
        if(r.failureProof?.proofHash!==failure.proofHash||canonicalJson(r.config)!==canonicalJson(config))fail('B00106_REMEDIAL_CLAIM_RESPONSE_INVALID');return r;
      });
      const raw=await nativePhase(state,save,'solve',claim.task,failure);if(raw.pending)return raw;
      const parsed=parseSolver(raw,s,config,failure),body={...raw,leaseToken:claim.task.lease_token};
      const hash=evidenceHash({native:parsed.native,observation:raw.observation,leaseFenceHash:evidenceHash(claim.task.lease_token)});
      return once(state,save,'solution',{inputHash:hash},async()=>{
        const r=await request('POST',prefix+'/openai-solution-plan',body);if(r?.recorded!==true||r.proof?.inputHash!==hash||r.proof?.solutionHash!==parsed.solutionHash)fail('B00106_SOLUTION_RESPONSE_INVALID');return r;
      },()=>reconcileProof('solution',hash));
    }),
    execute:()=>action(async(state,save)=>{
      const s=scopeOf(state),failure=requireResult(state,'failure').proof,solution=requireResult(state,'solution').proof,task=requireResult(state,'solution-claim').task;
      if(!state.steps['native-execute']?.result)assertBudget(task,'execute',now());
      if(typeof stageSolutionFile!=='function')fail('B00106_AUTHORIZED_SOLUTION_FILE_ADAPTER_REQUIRED');
      const checkedFile=r=>{if(r?.path!==artifactPath(s,'solution.json')||r.sha256!==solution.solutionHash)fail('B00106_SOLUTION_FILE_READBACK_REQUIRED');return r;};
      await once(state,save,'stage-solution',{path:artifactPath(s,'solution.json'),sha256:solution.solutionHash},async()=>{
        const r=await stageSolutionFile({path:artifactPath(s,'solution.json'),bytes:solution.solutionBytes,sha256:solution.solutionHash,scope:s});
        return checkedFile(r);
      },async()=>typeof readSolutionFile==='function'?checkedFile(await readSolutionFile({path:artifactPath(s,'solution.json'),sha256:solution.solutionHash})):null);
      const raw=await nativePhase(state,save,'execute',task,failure,solution);if(raw.pending)return raw;
      const parsed=parseExecution(raw,s,config,failure,solution),body={...raw,leaseToken:task.lease_token};
      const hash=evidenceHash({native:parsed.native,observation:raw.observation,leaseFenceHash:evidenceHash(task.lease_token)});
      return once(state,save,'result',{inputHash:hash},async()=>{
        const r=await request('POST',prefix+'/openai-solution-result',body);if(r?.recorded!==true||r.proof?.inputHash!==hash||!UUID.test(r.receiptId??''))fail('B00106_RESULT_RESPONSE_INVALID');return r;
      },()=>reconcileProof('execution',hash));
    })
  };
}

// Used only by the separately authenticated receiver after independent file/native reads.
export function receiverAck({preflight,observed,receiver}) {
  if(preflight?.proofs?.failure?.kind==='B00106_POSTNATIVE_FAILURE_PROOF')
    fail('B00106_POSTNATIVE_SIGNED_RECEIVER_REQUIRED');
  if(preflight?.scope!=='CST-DEV-B00106-OPENAI-SOLUTION'||preflight.bridgeStatus!=='WAITING_FOR_ACK'||preflight.callbackRecorded!==true||
      typeof receiver!=='string'||receiver.length<3||receiver.length>120||[B006_WORKER,'gpt02-dev-recovery'].includes(receiver))fail('B00106_INDEPENDENT_RECEIVER_REQUIRED');
  const s=scopeFor(preflight.bridgeJobId),config=preflight.config,p=preflight.proofs;
  const f=findProof([JSON.stringify(p.failure)],'B00106_FAILURE_PROOF',s,config),q=findProof([JSON.stringify(p.solution)],'B00106_SOLUTION_PROOF',s,config),r=findProof([JSON.stringify(p.execution)],'B00106_EXECUTION_PROOF',s,config);
  const initial=parseInitialFailure(observed?.initial,s,config),solver=parseSolver(observed?.solve,s,config,f),execution=parseExecution(observed?.execute,s,config,f,q);
  if(evidenceHash(initial.native)!==evidenceHash(f.native)||evidenceHash(solver.native)!==evidenceHash(q.native)||evidenceHash(execution.native)!==evidenceHash(r.native)||
      initial.report.artifact.sha256!==f.report.artifact.sha256||solver.solutionHash!==q.solutionHash||execution.report.artifact.sha256!==r.report.artifact.sha256)fail('B00106_RECEIVER_OBSERVATION_MISMATCH');
  return {eventId:'b00106-receiver:'+execution.native.runId,callbackId:s.callbackId,receiver,accepted:true};
}
