// CST-DEV: one-purpose nonce using EXISTING approval writer + reader.
// Both clients are provided by the existing pinned TLS connection factories.
// No direct network activity on import; no new login, worker, or OTP action.
import {createHash} from 'node:crypto';
import {TLSSocket} from 'node:tls';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
const TABLE='ai_task_bridge.b00106_review_renewal_nonces';
const ROLES={writer:'ai_task_b00106_owner_approval_writer_dev',
 reader:'ai_task_b00106_owner_approval_reader_dev'};
const deny=s=>{throw Error('B00106_RENEWAL_DB_'+s)};
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s);
function transport(c,role){
 if(!c||typeof c.query!=='function')deny('CLIENT_MISSING');
 if(process.env.NODE_ENV==='test'&&c.__b00106SyntheticRenewalTls===true)return;
 const p=c.connectionParameters,s=c.connection?.stream;
 if(p?.host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||
  p?.port!==5432||p?.user!==ROLES[role]||p?.database!=='postgres'||
  p?.ssl?.rejectUnauthorized!==true||p?.ssl?.servername!==p.host||
  !(s instanceof TLSSocket)||s.authorized!==true||s.encrypted!==true||
  s.destroyed===true||!['TLSv1.2','TLSv1.3'].includes(s.getProtocol())||
  !s.getPeerCertificate()?.raw)deny('PINNED_TLS_ROLE_REQUIRED');
}
async function check(c,kind){
 transport(c,kind);
 const result=await c.query(
  "SELECT current_user AS actor,session_user AS login,"+
  "r.rolcanlogin AS can_login,r.rolsuper AS superuser,r.rolbypassrls AS bypass_rls,"+
  "c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,"+
  "has_any_column_privilege(current_user,c.oid,'INSERT') AS can_insert,"+
  "has_any_column_privilege(current_user,c.oid,'SELECT') AS can_select,"+
  "has_any_column_privilege(current_user,c.oid,'UPDATE') AS can_update,"+
  "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete "+
  "FROM pg_roles r JOIN pg_class c ON c.oid=$1::regclass "+
  "WHERE r.rolname=current_user",[TABLE]);
 const x=result?.rows?.[0];
 if(result?.rowCount!==1||result.rows.length!==1||
  x.actor!==ROLES[kind]||x.login!==ROLES[kind]||x.can_login!==true||
  x.superuser!==false||x.bypass_rls!==false||x.rls!==true||x.forced!==true||
  x.can_update!==false||x.can_delete!==false||
  (kind==='writer'?(x.can_insert!==true||x.can_select!==false):
  (x.can_insert!==false||x.can_select!==true)))
  deny('EXACT_SCOPED_PRIVILEGES_REQUIRED');
}
const INSERT='INSERT INTO '+TABLE+
 ' (nonce_sha256,job_id,review_run_id,source_sha256,review_sha256,issued_at,expires_at)'+
 ' VALUES($1,$2::uuid,$3::uuid,$4,$5,to_timestamp($6::double precision/1000),'+
 'to_timestamp(($6::double precision+90000)/1000)) ON CONFLICT DO NOTHING';
// Read-only preflight; checks existing roles/ledger before exposing Owner OTP readiness.
export async function preflightB00106RenewalNonceRoles({withWriter,withReader,env=process.env}={}){
 if(env.NODE_ENV!=='development'||env.APP_ENV!=='development'||
  env.B00106_REVIEW_RENEWAL_ENABLED!=='true'||
  env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false'||
  typeof withWriter!=='function'||typeof withReader!=='function')
  deny('PREFLIGHT_DEFAULT_OFF');
 let writer,reader;
 try{
  writer=await withWriter();await writer.query('BEGIN READ ONLY');
  await check(writer,'writer');
  reader=await withReader();await reader.query('BEGIN READ ONLY');
  await check(reader,'reader');
  return Object.freeze({ready:true,grantsClaim:false});
 }finally{
  if(reader){await reader.query('ROLLBACK').catch(()=>{});await reader.end().catch(()=>{})}
  if(writer){await writer.query('ROLLBACK').catch(()=>{});await writer.end().catch(()=>{})}
 }
}
const SELECT='SELECT nonce_sha256,job_id::text AS job_id,review_run_id::text AS review_run_id,'+
 'source_sha256,review_sha256 FROM '+TABLE+' WHERE nonce_sha256=$1 AND job_id=$2::uuid LIMIT 2';
export function createB00106RenewalNoncePort({withWriter,withReader,env=process.env}={}){
 if(typeof withWriter!=='function'||typeof withReader!=='function')
  deny('EXISTING_SCOPED_PORTS_REQUIRED');
 return async input=>{
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development'||
   env.B00106_REVIEW_RENEWAL_ENABLED!=='true'||
   env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false')
   deny('DEFAULT_OFF');
  if(input?.kind!=='B00106_REVIEW_RENEWAL_NONCE_V1'||
   typeof input.nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.nonce)||
   Buffer.from(input.nonce,'base64url').length!==32||
   !uuid(input.reviewRunId)||!hex(input.sourceSha256)||!hex(input.reviewDigestSha256)||
   !Number.isSafeInteger(input.nowMs)||input.nowMs<=0)
   deny('PURPOSE_AND_INPUT_REQUIRED');
  const nonceHash=createHash('sha256').update(Buffer.from(input.nonce,'base64url')).digest('hex');
  const values=[nonceHash,B006_RECLAIM_BRIDGE,input.reviewRunId,
   input.sourceSha256,input.reviewDigestSha256,input.nowMs];
  let writer,reader;
  try{
   writer=await withWriter();await check(writer,'writer');
   const inserted=await writer.query(INSERT,values);
   if(inserted?.command!=='INSERT'||inserted.rowCount!==1)
    deny('NONCE_REPLAY_OR_INSERT_FAILURE');
   await writer.end();writer=null;
   reader=await withReader();await reader.query('BEGIN READ ONLY');
   await check(reader,'reader');
   const result=await reader.query(SELECT,[nonceHash,B006_RECLAIM_BRIDGE]);
   const x=result?.rows?.[0];
   if(result?.rowCount!==1||result.rows.length!==1||
    x.nonce_sha256!==nonceHash||x.job_id!==B006_RECLAIM_BRIDGE||
    x.review_run_id!==input.reviewRunId||x.source_sha256!==input.sourceSha256||
    x.review_sha256!==input.reviewDigestSha256)
    deny('INDEPENDENT_READBACK_REQUIRED');
   await reader.query('ROLLBACK');await reader.end();reader=null;
   // Unique PRIMARY KEY and INSERT rowCount=1 make replay impossible.
   return Object.freeze({kind:'B00106_RENEWAL_NONCE_ATOMIC_READBACK_V1',
    nonce:input.nonce,reviewRunId:input.reviewRunId,
    sourceSha256:input.sourceSha256,reviewDigestSha256:input.reviewDigestSha256,
    insertedExactlyOnce:true,independentDbAuthenticated:true,
    replayRejected:true,grantsClaim:false});
  }finally{
   if(reader){await reader.query('ROLLBACK').catch(()=>{});await reader.end().catch(()=>{})}
   if(writer)await writer.end().catch(()=>{});
  }
 };
}
