// Fixed read-only socket service. Existing systemd observer connector is the
// sole DB connection; no request parameters, credentials, raw events or writes.
import {generation3ObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs';
import {readAuthenticatedGeneration3Disposition} from './b00106-generation3-disposition-db-reader.mjs';
import {generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3ContinuationReviewSettings} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {readAuthenticatedGeneration3ContinuationAdmission,readAuthenticatedGeneration3ContinuationPair} from './b00106-generation3-continuation-admission-root.mjs';
import {readAuthenticatedGeneration3OperationalCheckpoint} from './b00106-generation3-consumed-state-reader.mjs';
import {readAuthenticatedGeneration3ReservationCheckpoint} from './b00106-generation3-reservation-reader.mjs';
import {readAuthenticatedGeneration3Receiver} from './b00106-generation3-root-receiver.mjs';
import {createServer} from 'node:http';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readB00106RecoveryCurrentCheckpoint} from './b00106-recovery-current-checkpoint.mjs';
import {readSuccessorHostCheckpoint} from './b00106-successor-host-checkpoint.mjs';
import {readSuccessorRootReceiver} from './b00106-successor-root-receiver.mjs';
import {readReplacementOperationalPreflight,readReplacementOperationalState,readReplacementBlockedReservation} from './b00106-replacement-archive-reader.mjs';
const SOCKET='/run/cst-b00106-recovery/read.sock';
if(process.platform!=='linux'||process.geteuid?.()!==0||
 process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true'||
 process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true')
 throw Error('B00106_RECOVERY_CHECKPOINT_SERVICE_DEFAULT_OFF');
let busy=false;
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 const g3Mode=process.env.B00106_GENERATION3_OBSERVER_ENABLED==='true'||process.env.B00106_GENERATION3_RUNTIME_ENABLED==='true';
 const g3=g3Mode&&generation3ObserverConfigured(process.env)&&req.url==='/v1/generation3-disposition';
 const g3Reservation=g3Mode&&generation3RootObserverConfigured(process.env)&&req.url==='/v1/generation3-reservation-checkpoint';
 const g3Operational=g3Mode&&generation3RootObserverConfigured(process.env)&&req.url==='/v1/generation3-operational-checkpoint';
 const g3Continuation=g3Mode&&generation3RootObserverConfigured(process.env)&&generation3ContinuationReviewSettings(process.env)&&req.url==='/v1/generation3-continuation-admission';
 const g3Pair=g3Mode&&generation3RootObserverConfigured(process.env)&&generation3ContinuationReviewSettings(process.env)&&req.url==='/v1/generation3-continuation-pair';
 const g3Terminal=req.url==='/v1/generation3-final-readback';
 const g3Receiver=g3Mode&&generation3RootObserverConfigured(process.env,Date.now(),g3Terminal)&&['/v1/generation3-receiver','/v1/generation3-final-readback'].includes(req.url);
 const enabled=!g3Mode&&process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED==='true';
 const replacementMode=process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true';
 const replacement=enabled&&replacementMode&&['/v1/replacement-otp-checkpoint','/v1/replacement-state-checkpoint','/v1/replacement-blocked-reservation'].includes(req.url);
 const replacementReceiver=enabled&&replacementMode&&['/v1/replacement-receiver','/v1/replacement-final-readback'].includes(req.url);
 const successor=req.url==='/v1/successor-checkpoint'&&enabled&&!replacementMode;
 const receiver=enabled&&!replacementMode&&['/v1/successor-receiver','/v1/successor-final-readback'].includes(req.url);
 if(req.method!=='GET'||(!g3&&!g3Reservation&&!g3Operational&&!g3Continuation&&!g3Pair&&!g3Receiver&&!successor&&!receiver&&!replacement&&!replacementReceiver&&(g3Mode||req.url!=='/v1/checkpoint'))||req.headers['content-length']||req.headers['transfer-encoding']){
  res.writeHead(404);res.end('{"error":"NOT_FOUND"}');return
 }
 if(busy){res.writeHead(503);res.end('{"error":"BUSY"}');return}
 busy=true;let c;
 try{
  let proof;
  if(g3)proof=await readAuthenticatedGeneration3Disposition();
  else if(g3Reservation)proof=await readAuthenticatedGeneration3ReservationCheckpoint();
  else if(g3Operational)proof=await readAuthenticatedGeneration3OperationalCheckpoint();
  else if(g3Pair)proof=await readAuthenticatedGeneration3ContinuationPair();
  else if(g3Continuation)proof=await readAuthenticatedGeneration3ContinuationAdmission();
  else if(g3Receiver)proof=await readAuthenticatedGeneration3Receiver(g3Terminal);
  else if(replacement){
   const reservationOnly=req.url==='/v1/replacement-blocked-reservation';
   const p=await (reservationOnly?readReplacementBlockedReservation():req.url==='/v1/replacement-state-checkpoint'?readReplacementOperationalState():readReplacementOperationalPreflight());
   const reserved=reservationOnly?!p.replacementAbsenceVerified:req.url==='/v1/replacement-state-checkpoint';
   proof={kind:reservationOnly?'B00106_REPLACEMENT_BLOCKED_RESERVATION_CHECKPOINT_V1':reserved?'B00106_REPLACEMENT_STATE_HOST_CHECKPOINT_V1':'B00106_REPLACEMENT_OTP_HOST_CHECKPOINT_V1',version:1,environment:'CST-DEV',
    successorId:p.rootPlan.successorId,candidateSha:p.rootPlan.candidateSha,mergeSha:p.rootPlan.mergeSha,
    configSha256:p.rootPlan.configSha256,manifest:p.proposalManifest,manifestSha256:p.proposalManifestSha256,
    dbObservedAt:p.observedAt,archivedDispositionAt:p.archivedDispositionAt,rootCustodyVerified:p.rootPlanCustodyVerified,
    ...(reservationOnly?{historicalExclusionVerified:p.archivedSuccessorHistoricalExclusionVerified}:{managedExclusionVerified:p.archivedSuccessorManagedExclusionVerified}),reviewVerified:p.reviewEvidenceVerified,
    independentDbAuthenticated:p.independentDbAuthenticated,scopePolicyVerified:p.ackEventScopeVerified,
    databaseFenceVerified:p.databaseFenceVerified,replacementAbsenceVerified:p.replacementAbsenceVerified,
    ...(reserved?{replacementStatus:p.replacementStatus,reservation:p.replacementReservation}:{}),
    grantsClaim:false,grantsExecution:false,grantsAck:false};
  }else if(successor)proof=await readSuccessorHostCheckpoint();
  else if(receiver||replacementReceiver)proof=await readSuccessorRootReceiver({terminal:['/v1/successor-final-readback','/v1/replacement-final-readback'].includes(req.url),replacement:replacementReceiver});
  else{c=await connectAuthenticatedB00106ObserverClient();proof=await readB00106RecoveryCurrentCheckpoint({client:c})}
  res.writeHead(200);res.end(JSON.stringify(proof));
 }catch{res.writeHead(503);res.end('{"error":"CHECKPOINT_UNAVAILABLE"}')}
 finally{if(c)await c.end().catch(()=>{});busy=false}
});
server.requestTimeout=10000;server.headersTimeout=5000;server.keepAliveTimeout=1000;
// The systemd socket creates the root-owned socket and controls its mode.
if(process.env.LISTEN_FDS!=='1'||Number(process.env.LISTEN_PID)!==process.pid)
 throw Error('B00106_RECOVERY_CHECKPOINT_SOCKET_ACTIVATION_REQUIRED');
server.listen({fd:3});

