// Root fixed, read-only pre-reservation proof. This endpoint cannot reserve.
import {generation3RootObserverConfigured,generation3NativeConfig} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {buildGeneration3ReservationManifest} from '../../artifacts/api-server/src/lib/b00106-generation3-reservation-manifest.mjs';
import {inspectGeneration3ReservationCheckpoint} from '../../artifacts/api-server/src/lib/b00106-generation3-reservation-checkpoint.mjs';
import {SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {readGeneration3DispositionInTransaction} from './b00106-generation3-disposition-db-reader.mjs';
import {readGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
const deny=x=>{throw Error('B00106_G3_RESERVATION_READER_'+x)};
const no={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
export async function readAuthenticatedGeneration3ReservationCheckpoint(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||!generation3RootObserverConfigured(process.env)||
 process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('ROOT_DEFAULT_OFF');
 const e=process.env,settings={review:{prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,
 expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE},consent:{prNumber:Number(e.B00106_GENERATION3_CONSENT_PR),
 approvalHead:e.B00106_GENERATION3_CONSENT_HEAD,consentBaseSha:e.B00106_GENERATION3_CONSENT_BASE_SHA,deployedSha:e.B00106_GENERATION3_CONSENT_DEPLOYED_SHA,deadline:e.B00106_GENERATION3_CONSENT_DEADLINE}};
 const review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');
 const custody=await readGeneration3RecoveryCustody(),config=generation3NativeConfig(e),i=generation3Identity();
 const c=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;await c.query("SET LOCAL TIME ZONE 'UTC'");
  const projection=await readGeneration3DispositionInTransaction(c);
  const q=await c.query(SUCCESSOR_PARENT_FACTS_SQL,[i.batchId,i.jobKey,i.parentBridgeId]);
  if(q.rowCount!==1||q.rows?.length!==1)deny('PARENT_EXACT_ROW');
  const parentFacts=q.rows[0].facts;
  await c.query('ROLLBACK');begun=false;
  if(!generation3RootObserverConfigured(process.env))deny('ROOT_DEFAULT_OFF');
  const reviewEvidenceSha256=evidenceHash(review);
  const proposal=buildGeneration3ReservationManifest({projection,parentFacts,custody,config,review:{prNumber:settings.review.prNumber,candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,reviewEvidenceSha256}});
  const proof={kind:'B00106_G3_RESERVATION_CHECKPOINT_V1',projection,parentFacts,custody,proposal,independentDbAuthenticated:true,databaseFenceVerified:true,reviewVerified:true,...no};
  inspectGeneration3ReservationCheckpoint(proof,settings,config,reviewEvidenceSha256);
  return proof;
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
