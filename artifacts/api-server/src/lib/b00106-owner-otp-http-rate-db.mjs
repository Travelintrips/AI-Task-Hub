// CST-DEV B001-06. Server-only, atomic PostgreSQL HTTP attempt budget.
// Table and grants are dormant. Never authorize an Owner event or worker.
import {createHash} from 'node:crypto';
import {inspectB00106RateWriterConnection} from './b00106-owner-otp-rate-readiness.mjs';
const fail=x=>{throw Error('B00106_HTTP_RATE_'+x)};
const phases={issue:3,confirm:5};
export const B00106_HTTP_RATE_SQL=
 'INSERT INTO ai_task_bridge.b00106_owner_otp_http_rate '+
 '(owner_sha256,phase,bucket_start,attempt_count) '+
 'VALUES($1,$2,to_timestamp($3),1) '+
 'ON CONFLICT (owner_sha256,phase,bucket_start) DO UPDATE '+
 'SET attempt_count=ai_task_bridge.b00106_owner_otp_http_rate.attempt_count+1 '+
 'WHERE ai_task_bridge.b00106_owner_otp_http_rate.attempt_count < $4 '+
 'RETURNING attempt_count';
const isHex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
/** Only a separately authenticated, scoped, TLS PostgreSQL login may call this.
 * The server owns the signed app identity, clock and database connection.
 * Any DB error or failed admission is DENY, never a memory fallback.
 */
export async function reserveB00106HttpAttemptOnce({phase,ownerId,sessionToken,nowMs,client,admit}={}){
 if(!Object.hasOwn(phases,phase)||typeof ownerId!=='string'||
  !ownerId.trim()||ownerId.length>128||
  typeof sessionToken!=='string'||sessionToken.length<48||
  !Number.isSafeInteger(nowMs)||nowMs<=0||
  !client||typeof client.query!=='function'||typeof admit!=='function')
  fail('TRUSTED_SERVER_INPUT_REQUIRED');
 const allowed=await admit(client);
 if(allowed!==true)fail('DEDICATED_TLS_RLS_WRITER_REQUIRED');
 // Stable owner bucket limits repeated JWT/session renewals independently.
 const ownerSha=createHash('sha256').update('B00106_OWNER_RATE_V1\n'+ownerId).digest('hex');
 if(!isHex(ownerSha))fail('DIGEST');
 const bucket=Math.floor(nowMs/900000)*900;
 const result=await client.query(B00106_HTTP_RATE_SQL,
  [ownerSha,phase,bucket,phases[phase]]);
 if(result?.command!=='INSERT'||!Number.isInteger(result.rowCount)||
  ![0,1].includes(result.rowCount))fail('UNTRUSTED_DB_RESULT');
 if(result.rowCount===0)return false;
 const count=result.rows?.[0]?.attempt_count;
 if(!Number.isInteger(count)||count<1||count>phases[phase])
  fail('UNTRUSTED_COUNT');
 return true;
}

/** Compose a trusted HTTP rate reservation port with a dedicated DB login.
 * Always close the connection, even after a denied quota or SQL error.
 * No process-global state, privileged-role fallback, or live mounting.
 */
export function makeB00106HttpRateReservationPort({withRateWriter,admit}={}){
 if(typeof withRateWriter!=='function'||
  (admit!==undefined&&(process.env.NODE_ENV!=='test'||typeof admit!=='function')))
  fail('TRUSTED_RATE_WRITER_PORT_REQUIRED');
 // Production requires database-derived login/TLS/RLS evidence, never a
 // caller-controlled boolean. Admission injection is test-mode only.
 const verify=admit??(async client=>(await inspectB00106RateWriterConnection({client})).eligibleForRateWrite);
 return async function reserveHttpAttemptOnce({phase,ownerId,sessionToken,nowMs}={}){
  let client;
  try{
   client=await withRateWriter();
   if(!client||typeof client.query!=='function'||typeof client.end!=='function')
    fail('DEDICATED_RATE_WRITER_CLIENT_REQUIRED');
   return await reserveB00106HttpAttemptOnce({
    phase,ownerId,sessionToken,nowMs,client,admit:verify
   });
  }finally{
   if(client&&typeof client.end==='function')await client.end().catch(()=>{});
  }
 };
}
