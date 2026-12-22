import {createHash} from 'node:crypto';
// Dedicated refresh composition: only the independent existing read-only
// principal is needed. Never make Owner OTP, mail, rate writer or consent
// writer ports a prerequisite for consuming a fresh GitHub decision.
export function inspectRefreshApprovalReaderSettings(env){
 const host=env?.B00106_APPROVAL_READER_DB_HOST,user=env?.B00106_APPROVAL_READER_DB_USER;
 const password=env?.B00106_APPROVAL_READER_DB_PASSWORD,caPem=env?.B00106_DB_CA_PEM,caSha256=env?.B00106_DB_CA_SHA256;
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
  ['B00106_OWNER_OTP_ISSUE_ENABLED','B00106_OWNER_OTP_HTTP_BINDING_ENABLED',
   'B00106_CONFIRMED_CONSENT_STAGE_ENABLED'].some(k=>env[k]!=='false')||
  host!=='db.xssrfshdrtdfupgqwfdw.supabase.co'||env?.B00106_APPROVAL_READER_DB_PORT!=='5432'||
  user!=='ai_task_b00106_owner_approval_reader_dev'||typeof password!=='string'||password.length<16||password.length>4096||
  typeof caPem!=='string'||!caPem.includes('-----BEGIN CERTIFICATE-----')||!caPem.includes('-----END CERTIFICATE-----')||
  typeof caSha256!=='string'||!(/^[a-f0-9]{64}$/).test(caSha256)||createHash('sha256').update(caPem).digest('hex')!==caSha256)
  return null;
 return Object.freeze({host,port:5432,database:'postgres',user,password,caPem,tlsServerName:host,caSha256});
}

// This internal pure surface constructor opens no connection and performs
// no action. Its actual callbacks are composed behind the exact image gate.
export function refreshRuntimePortSurface({candidateSha,withReader,readCurrentReview,readCurrentSnapshot,reconcileReplacement}){
 return Object.freeze({
  candidateSha,withReader,readCurrentReview,readCurrentSnapshot,
  reserveConfirmedSuccessor:({reviewEvidence}={})=>reconcileReplacement({reviewEvidence,reserve:true}),
  readConfirmedSuccessorReservation:()=>reconcileReplacement({reserve:false})
 });
}
