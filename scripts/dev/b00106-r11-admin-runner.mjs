// No HTTP/worker route. Fixed root-only administrative entrypoint, default OFF.
// Never generates an approval, stages custody, activates workers or retries apply.
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
import {R11_PIN,requireR11AdminOffGates,inspectR11AdminAuthority} from './b00106-r11-admin-authority.mjs';
import {R11_ADMIN_LOCK_SQL,R11_ADMIN_COMPARE_APPEND_SQL} from './b00106-r11-admin-disposition-writer.mjs';
import {inspectExistingSuccessorDevDsn,requirePinnedSuccessorCa,requireExactSuccessorTlsTransport} from '../../artifacts/api-server/src/lib/b00106-successor-db-client.mjs';
import {B00106_PREDECESSOR_SQL,B00106_PREDECESSOR_BRIDGE,inspectB00106SuccessorPredecessor} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {SUCCESSOR_PARENT_FACTS_SQL,inspectSuccessorParentFacts} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {R11_HISTORY_SQL,inspectR11HistoricalRow} from './b00106-r11-historical-readback-candidate.mjs';
import {DISPOSITION_LEDGER_SQL,G3_VISIBILITY_SQL,DISPOSITION_STATE_SQL,readGeneration3DispositionInTransaction} from './b00106-generation3-disposition-db-reader.mjs';
import {ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL} from './b00106-replacement-archive-reader.mjs';
import {SUCCESSOR_ACTIVATION_ROOT,readSuccessorRootProtectedFile} from './b00106-successor-host-checkpoint.mjs';
import {verifyExpiredInitialReviewedSource} from './b00106-expired-initial-reviewed-source.mjs';
import {readIndependentDevHoldReview,requireB00106RecoveryGithubReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {requireGeneration3ObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {readRefreshConsumptionInTransaction,refreshConsumptionExpectedFromReservation} from '../../artifacts/api-server/src/lib/b00106-refresh-consumption.mjs';
const s=r11CandidateScope(),batch='cca69bba-0582-474b-aec8-1c478afbf09e',key='b00106-successor-replacement-v1:'+s.historicalArchivedId,next='b00106-successor-replacement-v2:'+s.r11Id;
const deny=x=>{throw Error('B00106_R11_ADMIN_RUN_'+x)};
const one=q=>{if(q?.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW');return q.rows[0]};
const noGrants={grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
function parse(b){let v;try{v=JSON.parse(b.toString('utf8'))}catch{deny('CANONICAL_ROOT_FILE')};if(b.toString('utf8')!==canonicalJson(v)+'\n')deny('CANONICAL_ROOT_FILE');return v}
async function loadAuthority(apply){
 requireR11AdminOffGates(process.env,apply);
 if(process.platform!=='linux'||process.geteuid?.()!==0)deny('ROOT_REQUIRED');
 const files=['origin.json','approval.json','source-manifest.json'].map(x=>join(SUCCESSOR_ACTIVATION_ROOT,'r11-administrative-disposition',x));
 const read=()=>Promise.all(files.map(f=>readSuccessorRootProtectedFile(f,65536)));
 const bytes=await read(),[origin,approval,sourceManifest]=bytes.map(parse);
 const a=inspectR11AdminAuthority({origin,approval,sourceManifest});
 await verifyExpiredInitialReviewedSource({sourceManifest,approval,sourceRoot:resolve(fileURLToPath(new URL('../..',import.meta.url)))});
 const options={prNumber:a.reviewPr,candidateSha:a.reviewHead,expectedMergeSha:a.reviewMerge};
 const review=await readIndependentDevHoldReview(options);
 if(review.reviewer.toLowerCase()!=='bizportal')deny('EXACT_OWNER_REVIEW_REQUIRED');
 const check=async()=>{requireR11AdminOffGates(process.env,apply);requireB00106RecoveryGithubReview(review,options);
  if((await read()).some((b,i)=>!b.equals(bytes[i])))deny('ROOT_FILE_CHANGED');
  inspectR11AdminAuthority({origin,approval,sourceManifest});
 };
 await check();
 return {a,review,check,reviewSha256:evidenceHash({review,administrativeApprovalSha256:a.approvalSha256})};
}
// Fixed DEV-only direct TLS connection; not exported or available to runtime.
async function connectAdmin(){
 const dsn=process.env.SUPABASE_DATABASE_URL_DEV,settings=inspectExistingSuccessorDevDsn(dsn);
 const ca=requirePinnedSuccessorCa(process.env.B00106_DB_CA_PEM);
 const {default:pg}=await import('pg');
 const c=new pg.Client({...settings,password:decodeURIComponent(new URL(dsn).password),
 ssl:{ca,rejectUnauthorized:true,servername:settings.host,minVersion:'TLSv1.2'},connectionTimeoutMillis:6000,
 statement_timeout:12000,query_timeout:15000,application_name:'b00106-r11-admin-fixed-dev'});
 c.on('error',()=>{});
 try{await c.connect();requireExactSuccessorTlsTransport(c,'postgres');
 const p=one(await c.query("SELECT current_user AS actor,session_user AS login,current_database() AS db,current_setting('server_version_num')::int AS version,(SELECT system_identifier::text FROM pg_control_system()) AS cluster,coalesce((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false) AS tls"));
 if(p.actor!=='postgres'||p.login!=='postgres'||p.db!=='postgres'||p.version<170000||p.version>=180000||p.cluster!=='7637214177080662943'||p.tls!==true)deny('EXACT_DEV_ADMIN_PRINCIPAL');
 return c;
 }catch{await c.end().catch(()=>{});deny('DEV_ADMIN_CONNECTION_FAILED')}
}
async function readFacts(c,observer){
 if(observer)await requireGeneration3ObserverScope(c);else await requireParentDatabaseFence(c);
 const row=one(await c.query(R11_HISTORY_SQL,[s.r11Id,key,key+':'+s.r11Id]));
 const {reservation,claimId}=inspectR11HistoricalRow(row);
 const ledger=one(await c.query(DISPOSITION_LEDGER_SQL,[s.r11Id,s.nextId]));
 const p=one(await c.query(SUCCESSOR_PARENT_FACTS_SQL,[batch,'B001-06',s.parentId])).facts;
 const pred=inspectB00106SuccessorPredecessor(one(await c.query(B00106_PREDECESSOR_SQL,[batch,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
 const a=one(await c.query(ARCHIVED_JOB_SQL,[s.historicalArchivedId,'b00106-successor:'+s.parentId]));
 const ev=one(await c.query(ARCHIVED_EVENTS_SQL,[s.historicalArchivedId]));
 const v=one(await c.query(G3_VISIBILITY_SQL,[s.nextId,next,next+':'+s.nextId,'b00106-successor-replacement-reserved-v2:'+s.r11Id,batch]));
 inspectSuccessorParentFacts(p,{payload:reservation.payload});
 if(row.r11RowSha256!==R11_PIN.row||row.r11EventsSha256!==R11_PIN.events||claimId!==R11_PIN.claim||
 ledger.legacyLedgerSha256!==R11_PIN.ledger||ledger.priorConsumptionCount!==1||ledger.nextLedgerRowCount!==0||
 p.parentRowSha256!==R11_PIN.parentRow||p.historySha256!==R11_PIN.parentHistory||
 pred.originalPredecessorProofMatched!==true||pred.acceptanceSha256!==R11_PIN.predecessor||
 a.job_digest!==R11_PIN.archiveRow||a.status!=='FAILED'||ev.history_digest!==R11_PIN.archiveHistory||ev.events?.length!==3||
 v.batchB006!=='PENDING'||v.batchB007!=='PENDING'||['nextCollisionCount','nextReservationEventCount','nextSessionCount'].some(k=>v[k]!==0))deny('INCIDENT_CHANGED');
 if(observer){const proof=await readRefreshConsumptionInTransaction({client:c,expected:refreshConsumptionExpectedFromReservation(reservation)});
 if(proof.independentReadback!==true||proof.approvalPr!==549||proof.proofSha256!==s.refreshProofSha256)deny('PRIOR_CONSENT');}
 return Object.freeze({leaseFenceSha256:row.leaseFenceSha256,observedAt:new Date(row.observedAt).toISOString(),...noGrants});
}
async function observerRead(post,expected){
 const c=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;await c.query("SET LOCAL TIME ZONE 'UTC'");
 if(!post)return await readFacts(c,true);
 const p=await readGeneration3DispositionInTransaction(c);
 const r=one(await c.query(DISPOSITION_STATE_SQL,[s.r11Id,key,key+':'+s.r11Id]));
 if(p.dispositionEventId!==expected.id||r.leaseFenceSha256!==expected.leaseFenceSha256||r.firstTwoSha256!==R11_PIN.events||
 p.legacyLedgerSha256!==R11_PIN.ledger||r.events?.[2]?.payload?.independentCustodySha256!==expected.custodySha256||
 r.events?.[2]?.payload?.ownerReviewSha256!==expected.reviewSha256)deny('INDEPENDENT_POSTCOMMIT_MISMATCH');
 return Object.freeze({...p,independentDbAuthenticated:true,...noGrants});
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
export async function runR11AdministrativeDisposition(mode){
 if(arguments.length!==1||!['preflight','apply'].includes(mode))deny('EXACT_MODE');
 const apply=mode==='apply',auth=await loadAuthority(apply);
 const before=await observerRead(false);
 if(!apply)return Object.freeze({kind:'B00106_R11_ADMIN_PREFLIGHT_V1',scopeSha256:R11_SCOPE_SHA,independentDbAuthenticated:true,hold:true,...noGrants});
 const c=await connectAdmin();let begun=false,committing=false,committed=false,id=randomUUID();
 try{
 await c.query('BEGIN');begun=true;await c.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='12s'");
 await c.query(R11_ADMIN_LOCK_SQL);
 const locked=await readFacts(c,false);
 if(locked.leaseFenceSha256!==before.leaseFenceSha256)deny('LEASE_CHANGED');
 await auth.check();requireExactSuccessorTlsTransport(c,'postgres');
 // The two session markers are not authority: they follow TLS, root custody,
 // exact independent review, live OFF gates and the locked evidence checks.
 await c.query("SET LOCAL cst.verified_supabase_project_ref='xssrfshdrtdfupgqwfdw'; SET LOCAL cst.b00106_r11_admin_review='EXPLICIT_CSTDEV_R11_DISPOSITION_REVIEWED'");
 const r=one(await c.query(R11_ADMIN_COMPARE_APPEND_SQL,[R11_PIN.row,R11_PIN.events,R11_PIN.ledger,R11_PIN.parentHistory,R11_PIN.archiveHistory,R11_SCOPE_SHA,s.reservationReceiptId,R11_PIN.claim,auth.a.custodySha256,auth.reviewSha256,id,false,R11_PIN.parentRow,R11_PIN.archiveRow]));
 if(r.receiptId!==id)deny('APPEND_RECEIPT');
 const state=one(await c.query(DISPOSITION_STATE_SQL,[s.r11Id,key,key+':'+s.r11Id]));
 if(state.status!=='FAILED'||state.callbackAbsent!==true||state.resultVerifiedAbsent!==true||state.eventCount!==3||
 state.firstTwoSha256!==R11_PIN.events||state.leaseFenceSha256!==locked.leaseFenceSha256||state.events[2]?.id!==id)deny('ATOMIC_POSTCONDITION');
 await auth.check();committing=true;await c.query('COMMIT');begun=false;committed=true;
 }catch{throw Error(committing?'B00106_R11_ADMIN_COMMIT_UNCERTAIN_NEVER_RETRY':'B00106_R11_ADMIN_ABORTED_HOLD')}
 finally{if(begun&&!committing)await c.query('ROLLBACK').catch(()=>{});await c.end().catch(()=>{})}
 if(!committed)deny('COMMIT_UNCERTAIN_NEVER_RETRY');
 try{return await observerRead(true,{id,leaseFenceSha256:before.leaseFenceSha256,custodySha256:auth.a.custodySha256,reviewSha256:auth.reviewSha256})}
 catch{deny('COMMITTED_READBACK_UNAVAILABLE_NEVER_RETRY')}
}
