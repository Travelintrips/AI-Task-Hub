import type {Router,Request,Response,RequestHandler} from 'express';
import type {PoolClient} from 'pg';
import {randomUUID} from 'node:crypto';
import {pool} from '@workspace/db';
import {requireAuth,getCompanyIdForWrite} from '../middleware/auth';
import {safeUuid,validLeaseSeconds} from '../lib/job-bridge-validation';
import {planNextVerifiedBatchJob} from '../lib/autonomous-batch-bridge-identity';
import {successorReleaseRequested} from '../lib/b00106-successor-runtime-gate.mjs';
import {B006_BATCH,B006_JOB,B006_WORKER,b006Admission,scopeFor,evidenceHash,canonicalJson,parseInitialFailure,parseSolver,parseExecution,
  sealProof,findProof,functionalSummary,phaseChronology,type B006Configuration} from '../lib/b00106-openai-solution.mjs';
import {enabledB00106PostnativeSolverBridge,
 readB00106PostnativeFailureContext,verifyB00106PostnativeFailureHistory} from
 '../lib/b00106-postnative-failure-adapter.mjs';

const workerPath='/bridge/dev/batches/'+B006_BATCH+'/jobs/'+B006_JOB;
const ownerPath='/autonomous-batches/'+B006_BATCH+'/jobs/'+B006_JOB;
const deny=(code:string,status=409):never=>{throw Object.assign(Error(code),{httpStatus:status});};
const stamp=async(c:PoolClient)=>(await c.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
async function predecessorReady(c:PoolClient) {
  const r=await c.query("SELECT status,checkpoint,evidence FROM autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-05'",[B006_BATCH]),p=r.rows[0];
  return p?.status==='PASS'&&p.checkpoint?.startsWith('FUNCTIONAL_COMPLETE_B00105 ')&&Array.isArray(p.evidence)&&p.evidence.some((value:unknown)=>{
    if(typeof value!=='string')return false;try{return JSON.parse(value)?.kind==='B00105_FUNCTIONAL_ACCEPTANCE';}catch{return false;}
  });
}
async function snapshot(c:PoolClient,lock=false) {
  const rows=await c.query("SELECT j.status AS batch_status,j.checkpoint,j.evidence,j.updated_at,j.bridge_callback_id AS expected_callback_id,b.id,b.source,b.external_id,b.status AS bridge_status,b.owner,b.lease_token,b.lease_until,b.callback_id,b.result_summary,b.result_verified_at,b.callback_received_at FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1 AND a.company_id='default' AND j.job_key=$2"+(lock?' FOR UPDATE OF j,b':''),[B006_BATCH,B006_JOB]);
  const j=rows.rows[0];
  if(!j||j.source!=='OPENCLAW'||j.external_id!=='batch:'+B006_BATCH+':job:'+B006_JOB||j.expected_callback_id!=='b00106-owner-'+j.id)deny('B00106_ORIGINAL_BRIDGE_REQUIRED');
  if(!Array.isArray(j.evidence)||j.evidence.some((x:unknown)=>typeof x!=='string'))deny('B00106_EVIDENCE_REQUIRED');
  return j;
}
const scope=(j:any)=>scopeFor(j.id);
const inputHash=(input:any,parsed:any)=>evidenceHash({native:parsed.native,observation:input.observation,leaseFenceHash:evidenceHash(input.leaseToken??'')});
async function events(c:PoolClient,j:any) {
  const rows=await c.query('SELECT id,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 21',[j.id]);
  if(rows.rows.length>20)deny('B00106_UNEXPECTED_EVENT_HISTORY');return rows.rows;
}
function failureProof(j:any,config:B006Configuration) {
  if(already(j.evidence,'B00106_POSTNATIVE_FAILURE_PROOF')) {
    // Keep the real signed post-native proof distinct from the original
    // normal-worker failed run. This path is OFF until explicitly enabled.
    if(!enabledB00106PostnativeSolverBridge(process.env))
      deny('B00106_POSTNATIVE_RECOVERY_ADAPTER_DISABLED');
    return readB00106PostnativeFailureContext({
      evidence:j.evidence,scope:scope(j),config
    });
  }
  const p=findProof(j.evidence,'B00106_FAILURE_PROOF',scope(j),config);
  const parsed=parseInitialFailure({workerRun:p.native,observation:p.observation},scope(j),config);
  if(canonicalJson(parsed.report)!==canonicalJson(p.report)||p.leaseFenceHash!==p.report.release.leaseFenceHash)deny('B00106_FAILURE_PROOF_INVALID');
  return p;
}
function solutionProof(j:any,config:B006Configuration,failure:any) {
  const p=findProof(j.evidence,'B00106_SOLUTION_PROOF',scope(j),config);
  const parsed=parseSolver({workerRun:p.native,observation:{solutionBytes:p.solutionBytes}},scope(j),config,failure);
  if(parsed.solutionHash!==p.solutionHash||canonicalJson(parsed.solution)!==canonicalJson(p.solution)||p.failureProofHash!==failure.proofHash)deny('B00106_SOLUTION_PROOF_INVALID');
  return p;
}
function executionProof(j:any,config:B006Configuration,failure:any,solution:any) {
  const p=findProof(j.evidence,'B00106_EXECUTION_PROOF',scope(j),config);
  const parsed=parseExecution({workerRun:p.native,observation:p.observation},scope(j),config,failure,solution);
  if(p.summary!==functionalSummary(parsed,failure,solution)||j.result_summary!==p.summary)deny('B00106_EXECUTION_PROOF_INVALID');
  return p;
}
function failureHistory(rows:any[],p:any) {
  if(p.kind==='B00106_POSTNATIVE_FAILURE_PROOF'){
    verifyB00106PostnativeFailureHistory(rows,p);
    return;
  }
  const normal=rows.find(e=>e.id===p.normalClaimReceiptId),failed=rows.find(e=>e.id===p.failureReceiptId);
  if(normal?.kind!=='JOB_CLAIMED'||normal.sender!==B006_WORKER||!normal.event_id.startsWith('claimed:')||normal.payload?.b006OpenaiSolution===true||
      failed?.kind!=='WORKER_FAILED'||failed.sender!==B006_WORKER||failed.event_id!=='b00106-failure:'+p.native.runId||
      failed.payload?.failureProofHash!==p.proofHash||failed.payload?.inputHash!==p.inputHash||rows.filter(e=>e.kind==='WORKER_FAILED').length!==1||
      new Date(failed.received_at).getTime()<new Date(normal.received_at).getTime())deny('B00106_OFFICIAL_FAILURE_HISTORY_REQUIRED');
}
function remedialClaim(rows:any[],j:any,p:any,config:B006Configuration) {
  const claim=rows.find(e=>e.event_id==='b00106-solution-claimed:'+j.lease_token);
  if(claim?.kind!=='JOB_CLAIMED'||claim.sender!==B006_WORKER||claim.payload?.b006OpenaiSolution!==true||
      claim.payload?.failureProofHash!==p.proofHash||claim.payload?.releaseId!==config.releaseId||claim.payload?.sourceCommit!==config.sourceCommit||
      new Date(claim.received_at).getTime()<Date.parse(p.recordedAt))deny('B00106_REMEDIAL_CLAIM_REQUIRED');
  return claim;
}
function liveLease(j:any,input:any,release:any,at:Date) {
  if(!safeUuid(input.leaseToken)||j.owner!==B006_WORKER||j.lease_token!==input.leaseToken||j.bridge_status!=='RUNNING'||
      !j.lease_until||new Date(j.lease_until).getTime()<=at.getTime()||release.leaseFenceHash!==evidenceHash(input.leaseToken)||
      Date.parse(release.issuedAt)>at.getTime()+5000||Date.parse(release.leaseExpiresAt)!==new Date(j.lease_until).getTime()||
      j.callback_id||j.result_verified_at||j.callback_received_at)deny('B00106_ACTIVE_RELEASE_LEASE_REQUIRED');
}
async function transaction(res:Response,work:(c:PoolClient,config:B006Configuration)=>Promise<any>) {
  const config=successorReleaseRequested()?null:b006Admission(process.env);if(!config){res.status(404).json({error:'B00106_ADMISSION_DISABLED'});return;}
  const c=await pool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
  try{await c.query('BEGIN');if(!await predecessorReady(c))deny('B00106_B00105_FUNCTIONAL_COMPLETE_REQUIRED');const result=await work(c,config);await c.query('COMMIT');res.json(result);}
  catch(error){await c.query('ROLLBACK').catch(()=>undefined);const e=error as Error&{httpStatus?:number};const known=/^B00106_[A-Z0-9_]+$/.test(e.message);
    res.status(e.httpStatus??(known?409:503)).json({error:known?e.message:'B00106_LIFECYCLE_UNAVAILABLE'});
  }finally{c.release();}
}
async function append(c:PoolClient,j:any,proof:any,checkpoint:string) {
  await c.query("UPDATE autonomous_batch_jobs SET status='FAILED',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=clock_timestamp() WHERE batch_id=$1 AND job_key=$2",[B006_BATCH,B006_JOB,checkpoint,JSON.stringify([...j.evidence,JSON.stringify(proof)]),B006_WORKER]);
}
function already(evidence:string[],kind:string) {return evidence.some(value=>{try{return JSON.parse(value)?.kind===kind;}catch{return false;}});}

export function attachB006WorkerRoutes(router:Router,authentication:RequestHandler) {
  router.get(workerPath+'/openai-solution-preflight',authentication,async(_req:Request,res:Response)=>transaction(res,async(c,config)=>{
    const j=await snapshot(c),p:any={};
    if(already(j.evidence,'B00106_FAILURE_PROOF')||
       already(j.evidence,'B00106_POSTNATIVE_FAILURE_PROOF'))
      p.failure=failureProof(j,config);
    if(already(j.evidence,'B00106_SOLUTION_PROOF'))p.solution=solutionProof(j,config,p.failure);
    if(already(j.evidence,'B00106_EXECUTION_PROOF'))p.execution=executionProof(j,config,p.failure,p.solution);
    const history=await events(c,j);if(p.failure)failureHistory(history,p.failure);
    return {scope:'CST-DEV-B00106-OPENAI-SOLUTION',...scope(j),config,workerId:B006_WORKER,batchStatus:j.batch_status,bridgeStatus:j.bridge_status,
      leaseExpiresAt:j.lease_until,callbackRecorded:!!j.callback_id,receiverVerified:!!j.result_verified_at,
      recoveryEligible:!!p.failure&&j.batch_status==='FAILED'&&j.bridge_status==='FAILED'&&(!j.lease_until||new Date(j.lease_until).getTime()<=(await stamp(c)).getTime())&&
        !history.some(e=>e.payload?.b006OpenaiSolution===true||e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK'),proofs:p};
  }));
  // A validated normal-worker failure and its batch checkpoint commit together.
  router.post(workerPath+'/openai-solution-failure',authentication,async(req:Request,res:Response)=>transaction(res,async(c,config)=>{
    const input=req.body??{},j=await snapshot(c,true),parsed=parseInitialFailure(input,scope(j),config),hash=inputHash(input,parsed);
    if(already(j.evidence,'B00106_POSTNATIVE_FAILURE_PROOF'))
      deny('B00106_POSTNATIVE_FAILURE_ALREADY_SEALED');
    if(already(j.evidence,'B00106_FAILURE_PROOF')) {
      const proof=failureProof(j,config);failureHistory(await events(c,j),proof);
      if(proof.inputHash!==hash)deny('B00106_FAILURE_REPLAY_MISMATCH');
      return {recorded:true,duplicate:true,status:j.batch_status,failureReceiptId:proof.failureReceiptId,proof};
    }
    if(!['PENDING','RUNNING'].includes(j.batch_status))deny('B00106_INITIAL_BATCH_STATE_REQUIRED');
    const at=await stamp(c);liveLease(j,input,parsed.report.release,at);phaseChronology(parsed.artifact.recordedAt,parsed.report.release,at);
    const rows=await events(c,j),normal=rows.find(e=>e.event_id==='claimed:'+input.leaseToken&&e.kind==='JOB_CLAIMED'&&e.sender===B006_WORKER);
    const dispatched=await c.query("SELECT 1 FROM autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key=$2 AND status='DELIVERED'",[B006_BATCH,B006_JOB]);
    if(!normal||dispatched.rowCount!==1||rows.some(e=>['WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK'].includes(e.kind))||
        Date.parse(parsed.report.release.issuedAt)<new Date(normal.received_at).getTime())deny('B00106_INITIAL_CLAIM_REQUIRED');
    const receipt=await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,'WORKER_FAILED',$3,'{}'::jsonb,$4) RETURNING id",[j.id,'b00106-failure:'+parsed.native.runId,B006_WORKER,at]);
    const proof=sealProof('B00106_FAILURE_PROOF',{...scope(j),...config,recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,observation:parsed.observation,
      normalClaimReceiptId:normal.id,failureReceiptId:receipt.rows[0].id,leaseFenceHash:evidenceHash(input.leaseToken),inputHash:hash,previousCheckpoint:j.checkpoint??null});
    await c.query('UPDATE ai_task_bridge.job_events SET payload=$2::jsonb WHERE id=$1',[receipt.rows[0].id,JSON.stringify({b006Failure:true,failureProofHash:proof.proofHash,inputHash:hash,releaseId:config.releaseId,sourceCommit:config.sourceCommit})]);
    await c.query("UPDATE ai_task_bridge.jobs SET status='FAILED',result_summary=$2,updated_at=$3 WHERE id=$1",[j.id,JSON.stringify({kind:'B00106_WORKER_FAILURE',runId:parsed.native.runId,failureProofHash:proof.proofHash,exitCode:65}),at]);
    await append(c,j,proof,'CONTROLLED_FAILED_B00106 '+parsed.native.runId+'; JSON parse failed. Next: bounded OpenAI solution on this job.');
    return {recorded:true,duplicate:false,status:'FAILED',failureReceiptId:receipt.rows[0].id,proof};
  }));
  router.post(workerPath+'/openai-solution-claim',authentication,async(req:Request,res:Response)=>transaction(res,async(c,config)=>{
    const seconds=validLeaseSeconds(req.body?.leaseSeconds??900);if(seconds===null)deny('B00106_INVALID_LEASE',400);
    const j=await snapshot(c,true),proof=failureProof(j,config),rows=await events(c,j),at=await stamp(c);failureHistory(rows,proof);
    if(j.batch_status!=='FAILED'||j.bridge_status!=='FAILED'||j.owner!==B006_WORKER||j.callback_id||j.result_verified_at||j.callback_received_at||
        (j.lease_until&&new Date(j.lease_until).getTime()>at.getTime())||rows.some(e=>e.payload?.b006OpenaiSolution===true||e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK'))deny('B00106_REMEDIATION_NOT_CLAIMABLE');
    const lease=randomUUID();
    const changed=await c.query("UPDATE ai_task_bridge.jobs SET status='RUNNING',owner=$2,lease_token=$3,lease_until=$5::timestamptz+($4*interval '1 second'),updated_at=$5 WHERE id=$1 RETURNING id,status,owner,lease_token,lease_until",[j.id,B006_WORKER,lease,seconds,at]);
    await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,'JOB_CLAIMED',$3,$4::jsonb,$5)",[j.id,'b00106-solution-claimed:'+lease,B006_WORKER,JSON.stringify({b006OpenaiSolution:true,releaseId:config.releaseId,sourceCommit:config.sourceCommit,failureProofHash:proof.proofHash}),at]);
    return {accepted:true,scope:'CST-DEV-B00106-OPENAI-SOLUTION',task:changed.rows[0],failureProof:proof,config};
  }));
  router.post(workerPath+'/openai-solution-plan',authentication,async(req:Request,res:Response)=>transaction(res,async(c,config)=>{
    const input=req.body??{},j=await snapshot(c,true),failure=failureProof(j,config),parsed=parseSolver(input,scope(j),config,failure),hash=inputHash(input,parsed);
    if(already(j.evidence,'B00106_SOLUTION_PROOF')) {
      const proof=solutionProof(j,config,failure);if(proof.inputHash!==hash)deny('B00106_SOLUTION_REPLAY_MISMATCH');
      return {recorded:true,duplicate:true,proof};
    }
    const rows=await events(c,j);failureHistory(rows,failure);const claim=remedialClaim(rows,j,failure,config),at=await stamp(c);
    if(j.batch_status!=='FAILED')deny('B00106_FAILED_BATCH_REQUIRED');liveLease(j,input,parsed.report.release,at);
    if(Date.parse(parsed.report.release.issuedAt)<new Date(claim.received_at).getTime())deny('B00106_RELEASE_PRECEDES_CLAIM');
    const proof=sealProof('B00106_SOLUTION_PROOF',{...scope(j),...config,recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,
      solution:parsed.solution,solutionBytes:parsed.solutionBytes,solutionHash:parsed.solutionHash,failureProofHash:failure.proofHash,
      claimReceiptId:claim.id,leaseFenceHash:evidenceHash(input.leaseToken),inputHash:hash});
    await append(c,j,proof,'SOLUTION_READY_B00106 '+parsed.native.runId+'; '+parsed.solution.action+'; awaiting bounded execution.');
    return {recorded:true,duplicate:false,proof};
  }));
  router.post(workerPath+'/openai-solution-result',authentication,async(req:Request,res:Response)=>transaction(res,async(c,config)=>{
    const input=req.body??{},j=await snapshot(c,true),failure=failureProof(j,config),solution=solutionProof(j,config,failure),parsed=parseExecution(input,scope(j),config,failure,solution),hash=inputHash(input,parsed);
    const rows=await events(c,j);failureHistory(rows,failure);const claim=remedialClaim(rows,j,failure,config);
    if(already(j.evidence,'B00106_EXECUTION_PROOF')) {
      const proof=executionProof(j,config,failure,solution),receipt=rows.find(e=>e.id===proof.resultReceiptId);
      if(proof.inputHash!==hash||receipt?.payload?.executionProofHash!==proof.proofHash||!['WAITING_FOR_ACK','COMPLETED'].includes(j.bridge_status))deny('B00106_RESULT_REPLAY_MISMATCH');
      return {recorded:true,duplicate:true,status:j.bridge_status,receiptId:proof.resultReceiptId,proof};
    }
    const at=await stamp(c);if(j.batch_status!=='FAILED')deny('B00106_FAILED_BATCH_REQUIRED');liveLease(j,input,parsed.report.release,at);phaseChronology(parsed.artifact.recordedAt,parsed.report.release,at);
    if(parsed.report.release.leaseFenceHash!==solution.leaseFenceHash||Date.parse(parsed.report.release.issuedAt)<Date.parse(solution.recordedAt)||
        rows.some(e=>e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK'))deny('B00106_SOLUTION_EXECUTION_ORDER_REQUIRED');
    const summary=functionalSummary(parsed,failure,solution);
    const receipt=await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,'RESULT_RECORDED',$3,'{}'::jsonb,$4) RETURNING id",[j.id,'b00106-result:'+parsed.native.runId,B006_WORKER,at]);
    const proof=sealProof('B00106_EXECUTION_PROOF',{...scope(j),...config,recordedAt:at.toISOString(),native:parsed.native,report:parsed.report,observation:parsed.observation,
      failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,claimReceiptId:claim.id,resultReceiptId:receipt.rows[0].id,inputHash:hash,summary});
    await c.query('UPDATE ai_task_bridge.job_events SET payload=$2::jsonb WHERE id=$1',[receipt.rows[0].id,JSON.stringify({b006OpenaiSolution:true,callbackId:j.expected_callback_id,executionProofHash:proof.proofHash,failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,summaryHash:evidenceHash(summary)})]);
    await c.query("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id=$2,result_summary=$3,updated_at=$4 WHERE id=$1",[j.id,j.expected_callback_id,summary,at]);
    await append(c,j,proof,'EXECUTION_VERIFIED_B00106 '+parsed.native.runId+'; independent receiver ACK and Owner acceptance pending.');
    return {recorded:true,duplicate:false,status:'WAITING_FOR_ACK',receiptId:receipt.rows[0].id,proof};
  }));
}

function owner(req:Request,res:Response) {
  if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return false;}
  if(getCompanyIdForWrite(req)!=='default'){res.status(404).json({error:'JOB_NOT_FOUND'});return false;}return true;
}
export function attachB006OwnerRoutes(router:Router) {
  router.get(ownerPath+'/openai-solution-admission',requireAuth,async(req:Request,res:Response)=>{
    if(!owner(req,res))return;const config=successorReleaseRequested()?null:b006Admission(process.env);
    if(!config){res.json({enabled:false,proposal:true,predecessorReady:false,config:null});return;}
    const c=await pool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
    try{const ready=await predecessorReady(c);res.json({enabled:ready,proposal:false,predecessorReady:ready,config});}
    catch{res.status(503).json({error:'B00106_LIFECYCLE_UNAVAILABLE'});}finally{c.release();}
  });
  // Registered ahead of the generic audit route, including while B006 is disabled.
  router.post(ownerPath+'/accept-verified-bridge',requireAuth,async(req:Request,res:Response)=>{
    if(!owner(req,res))return;
    await transaction(res,async(c,config)=>{
      if(req.body?.acceptanceKind!=='FUNCTIONAL')deny('B00106_FUNCTIONAL_ACCEPTANCE_REQUIRED');
      const j=await snapshot(c,true),failure=failureProof(j,config),solution=solutionProof(j,config,failure),execution=executionProof(j,config,failure,solution),rows=await events(c,j);
      failureHistory(rows,failure);
      // A successful local cross-review is NOT a signed receiver receipt.
      // Until a separate authenticated native observer and dedicated ACK
      // writer are installed, even switching on the DEV feature flag must
      // never allow Owner acceptance of post-native evidence.
      if(failure.kind==='B00106_POSTNATIVE_FAILURE_PROOF')
        deny('B00106_POSTNATIVE_SIGNED_RECEIVER_RECEIPT_REQUIRED');
      const claim=remedialClaim(rows,j,failure,config),results=rows.filter(e=>e.kind==='RESULT_RECORDED'),acks=rows.filter(e=>e.kind==='CALLBACK_ACK'),result=results[0],ack=acks[0];
      if(!['FAILED','PASS'].includes(j.batch_status)||j.bridge_status!=='COMPLETED'||j.owner!==B006_WORKER||j.callback_id!==j.expected_callback_id||
          !j.callback_received_at||!j.result_verified_at||results.length!==1||acks.length!==1||result.id!==execution.resultReceiptId||result.event_id!=='b00106-result:'+execution.native.runId||
          result.sender!==B006_WORKER||result.payload?.executionProofHash!==execution.proofHash||result.payload?.solutionProofHash!==solution.proofHash||
          result.payload?.failureProofHash!==failure.proofHash||result.payload?.summaryHash!==evidenceHash(j.result_summary)||result.payload?.callbackId!==j.expected_callback_id||
          ack.sender===B006_WORKER||ack.sender==='gpt02-dev-recovery'||ack.payload?.callbackId!==j.expected_callback_id||
          new Date(result.received_at).getTime()<new Date(claim.received_at).getTime()||new Date(ack.received_at).getTime()<new Date(result.received_at).getTime())deny('B00106_INDEPENDENT_VERIFIED_RECEIPTS_REQUIRED');
      if(j.batch_status==='PASS') {
        if(!j.checkpoint?.startsWith('FUNCTIONAL_COMPLETE_B00106 '))deny('B00106_ACCEPTANCE_HISTORY_REQUIRED');
        return {accepted:true,alreadyAccepted:true,jobKey:B006_JOB,status:'PASS',acceptanceKind:'FUNCTIONAL'};
      }
      const proof=sealProof('B00106_FUNCTIONAL_ACCEPTANCE',{...scope(j),...config,recordedAt:(await stamp(c)).toISOString(),failureProofHash:failure.proofHash,solutionProofHash:solution.proofHash,executionProofHash:execution.proofHash,resultReceiptId:result.id,ackReceiptId:ack.id,receiver:ack.sender});
      const accepted=await c.query("UPDATE autonomous_batch_jobs SET status='PASS',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=clock_timestamp() WHERE batch_id=$1 AND job_key=$2 AND status='FAILED'",[B006_BATCH,B006_JOB,'FUNCTIONAL_COMPLETE_B00106 '+execution.native.runId+'; original failure '+failure.native.runId+'; solution '+solution.native.runId+'; independent receiver '+ack.sender,JSON.stringify([...j.evidence,JSON.stringify(proof)]),B006_WORKER]);
      if(accepted.rowCount!==1)deny('B00106_ACCEPTANCE_STATE_CHANGED');
      // B001-07 candidate: only after this existing, fully verified Owner
      // acceptance. No dispatch, claim, new authority or change to B006 guards.
      // Same transaction: any SQL failure rolls back the acceptance and intent.
      let nextJobQueued=false;
      if(process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&
          process.env.AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED==='true'){
        const scope={batchId:B006_BATCH,companyId:'default'};
        const registry=await c.query("SELECT j.job_key,j.status,j.evidence,j.bridge_job_id,j.bridge_callback_id FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id WHERE a.id=$1 AND a.company_id=$2 ORDER BY j.job_key",[scope.batchId,scope.companyId]);
        const plan=planNextVerifiedBatchJob({scope,snapshot:{...scope,jobs:registry.rows},
          identity:{...scope,jobKey:B006_JOB,bridgeJobId:j.id,callbackId:j.expected_callback_id},
          ack:{bridgeJobId:j.id,callbackId:j.callback_id,status:j.bridge_status,verifiedAt:new Date(j.result_verified_at).toISOString()}});
        if(plan?.predecessor===B006_JOB&&plan.nextJobKey==='B001-07'){
          const intent=await c.query('SELECT autonomous_batch_enqueue_verified_successor($1,$2,$3) AS enqueued',[plan.batchId,plan.predecessor,plan.nextJobKey]);
          nextJobQueued=intent.rows[0]?.enqueued===true;
        }
      }
      return {accepted:true,alreadyAccepted:false,jobKey:B006_JOB,status:'PASS',acceptanceKind:'FUNCTIONAL',evidenceCount:j.evidence.length+1,...(nextJobQueued?{nextJobIntentQueued:true}:{})};
    });
  });
}
