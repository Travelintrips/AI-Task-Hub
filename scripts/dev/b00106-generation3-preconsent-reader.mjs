// Fixed pre-consent root readback. This generates only a proposal from current
// read-only CST-DEV evidence after code review and merge. No consent writer,
// mutable DB connection, production access or dispatch is available here.
import {join} from 'node:path';
import {generation3NativeConfig,G3_RUNTIME_LEGACY_OFF} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {buildGeneration3ReservationManifest} from '../../artifacts/api-server/src/lib/b00106-generation3-reservation-manifest.mjs';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {inspectGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {readGeneration3DispositionInTransaction} from './b00106-generation3-disposition-db-reader.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
const deny=x=>{throw Error('B00106_G3_PRECONSENT_'+x)},sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export function generation3PreconsentConfigured(e){
 return e?.NODE_ENV==='development'&&e.APP_ENV==='development'&&e.NODE_TEST_CONTEXT===undefined&&
 e.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&e.AI_TASK_DEV_B00106_ADMIN_HOLD==='true'&&
 e.B00106_GENERATION3_PRECONSENT_READ_ENABLED==='true'&&e.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED==='true'&&
 e.B00106_GITHUB_APP_REVIEW_AUTH_ENABLED==='true'&&G3_RUNTIME_LEGACY_OFF.every(k=>e[k]==='false')&&
 ['B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_OBSERVER_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED','B00106_GENERATION3_EXECUTION_ENABLED','B00106_GENERATION3_RECEIVER_ENABLED','B00106_GENERATION3_COORDINATOR_ENABLED'].every(k=>e[k]==='false')&&
 ['B00106_GENERATION3_CONSENT_PR','B00106_GENERATION3_CONSENT_HEAD','B00106_GENERATION3_CONSENT_DEADLINE','B00106_GENERATION3_CONSENT_BASE_SHA','B00106_GENERATION3_CONSENT_DEPLOYED_SHA',
 'B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_GENERATION3_LIFECYCLE_FIXTURE','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'].every(k=>e[k]===undefined)&&
 /^[1-9][0-9]{0,8}$/.test(e.B00106_GENERATION3_RUNTIME_REVIEW_PR??'')&&Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR)>555&&
 sha(e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD)&&sha(e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE)&&e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD!==e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE&&!!generation3NativeConfig(e);
}
export async function readGeneration3PreconsentProposal(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||!generation3PreconsentConfigured(process.env))deny('ROOT_HOLD_REQUIRED');
 const e=process.env,i=generation3Identity(),config=generation3NativeConfig(e);
 const opts={prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE};
 const review=await readIndependentDevHoldReview(opts);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');
 const path=join(SUCCESSOR_ACTIVATION_ROOT,'generation3-activation','custody.json');
 const bytes=await readSuccessorRootProtectedFile(path,32768);let raw;
 try{raw=JSON.parse(bytes.toString('utf8'))}catch{deny('CUSTODY_BYTES')}
 if(bytes.toString('utf8')!==canonicalJson(raw)+'\n')deny('CUSTODY_BYTES');
 const custody=inspectGeneration3RecoveryCustody(raw);
 const c=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await c.query("SET LOCAL TIME ZONE 'UTC'");
  const projection=await readGeneration3DispositionInTransaction(c);
  const q=await c.query(SUCCESSOR_PARENT_FACTS_SQL,[i.batchId,i.jobKey,i.parentBridgeId]);
  if(q.rowCount!==1||q.rows?.length!==1||projection.scopePolicyVerified!==true)deny('EXACT_ROW');
  await c.query('ROLLBACK');begun=false;
  if(!(await readSuccessorRootProtectedFile(path,32768)).equals(bytes)||!generation3PreconsentConfigured(process.env))deny('CUSTODY_OR_GATE_CHANGED');
  const proposal=buildGeneration3ReservationManifest({projection,parentFacts:q.rows[0].facts,custody,config,
   review:{prNumber:opts.prNumber,candidateSha:opts.candidateSha,mergeSha:opts.expectedMergeSha,reviewEvidenceSha256:evidenceHash(review)}});
  return Object.freeze({kind:'B00106_G3_PRECONSENT_ROOT_READBACK_V1',proposal,config,custodyObservationSha256:custody.currentObservationSha256,custodyExpiresAt:custody.expiresAt,
   independentDbAuthenticated:true,rootCustodyVerified:true,reviewVerified:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
