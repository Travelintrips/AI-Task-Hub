// B001-06 DEV: independent READ ONLY proof of the original OpenClaw nonce.
// Existing approval reader only; no new DB connector or privileges requested.
// Does not issue receipts, write SQL, authorize Owner/worker or alter policy.
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {TLSSocket} from 'node:tls';
const deny=s=>{throw Error('B00106_ORIGINAL_NONCE_READER_'+s)};
const ROLE='ai_task_b00106_owner_approval_reader_dev';
const TABLE='ai_task_bridge.b00106_openclaw_review_consumptions';
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
export async function readB00106OriginalReviewNonce({
 client,reviewRunId,sourceSha256,reviewDigestSha256
}={}){
 if(!client||typeof client.query!=='function'||!uuid(reviewRunId)||
  !hex(sourceSha256)||!hex(reviewDigestSha256))
  deny('PINNED_INPUT_REQUIRED');
 const params=client.connectionParameters;
 if(!(process.env.NODE_ENV==='test'&&client.__b00106SyntheticReadonlyClient===true)){
  const stream=client.connection?.stream;
  if(params?.host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||
    params.port!==5432||params.user!==ROLE||params.database!=='postgres'||
    params.ssl?.rejectUnauthorized!==true||
    params.ssl?.servername!==params.host||
    !(stream instanceof TLSSocket)||stream.authorized!==true||
    stream.encrypted!==true||stream.destroyed===true||
    !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
    !stream.getPeerCertificate()?.raw)
    deny('PINNED_TLS_READ_ONLY_CONNECTION_REQUIRED');
 }
 const role=await client.query(
  "SELECT current_user AS actor,session_user AS login,"+
  "current_setting('transaction_read_only') AS readonly,"+
  "has_column_privilege(current_user,$1,'job_id','SELECT') AS job_select,"+
  "has_column_privilege(current_user,$1,'source_sha256','SELECT') AS source_select,"+
  "has_column_privilege(current_user,$1,'review_run_id','SELECT') AS run_select,"+
  "has_any_column_privilege(current_user,$1,'INSERT') AS any_insert,"+
  "has_any_column_privilege(current_user,$1,'UPDATE') AS any_update,"+
  "has_table_privilege(current_user,$1,'INSERT') AS can_insert,"+
  "has_table_privilege(current_user,$1,'UPDATE') AS can_update,"+
  "has_table_privilege(current_user,$1,'DELETE') AS can_delete,"+
  "c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls "+
  "FROM pg_class c WHERE c.oid=$1::regclass",[TABLE]);
 const r=role?.rows?.[0];
 if(role?.rowCount!==1||role.rows.length!==1||r.actor!==ROLE||r.login!==ROLE||
  r.readonly!=='on'||r.job_select!==true||r.source_select!==true||
  r.run_select!==true||
  r.any_insert!==false||r.any_update!==false||
  r.can_insert!==false||r.can_update!==false||r.can_delete!==false||
  r.rls!==true||r.force_rls!==true)
  deny('EXISTING_READER_PRIVILEGES_NOT_PROVEN');
 const found=await client.query(
  'SELECT job_id::text AS job_id,source_sha256,review_run_id::text AS review_run_id FROM '+TABLE+
  ' WHERE job_id=$1::uuid AND source_sha256=$2 AND review_run_id=$3::uuid LIMIT 2',
  [B006_RECLAIM_BRIDGE,sourceSha256,reviewRunId]);
 const e=found?.rows?.[0];
 if(found?.rowCount!==1||found.rows.length!==1||e.job_id!==B006_RECLAIM_BRIDGE||
  e.source_sha256!==sourceSha256||e.review_run_id!==reviewRunId)
  deny('EXACT_ORIGINAL_CONSUMPTION_NOT_FOUND');
 return Object.freeze({
  kind:'B00106_DURABLE_REVIEW_NONCE_READBACK_V1',
  independentDbAuthenticated:true,originalNonceConsumedExactlyOnce:true,
  reviewRunId,sourceSha256,reviewDigestSha256,
  ownerApprovalRecorded:false,grantsClaim:false});
}
