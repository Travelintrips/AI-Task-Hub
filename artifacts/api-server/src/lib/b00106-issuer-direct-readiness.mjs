// CST-DEV B001-06: authenticated-issuer readiness, SELECT only.
// Stops a source-only writer from pretending a NOLOGIN role has an active
// TLS PostgreSQL connection. No login creation, password, policy or grant.
// The caller must supply a direct TLS client; this cannot attest the CA pin.
import {inspectB00106IssuerTransport} from './b00106-issuer-pooler-transport.mjs';
const deny=x=>{throw Error('B00106_ISSUER_READY_'+x)};
const ROLE='ai_task_b00106_v2_owner_issuer_dev';
export const B00106_ISSUER_READINESS_SQL=`
SELECT current_user AS actor, session_user AS login,
 r.rolcanlogin AS can_login, NOT r.rolbypassrls AND NOT r.rolsuper AS unprivileged,
 s.ssl AS tls_active, s.version AS tls_version,
 c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls,
 has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
 has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
 has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
 has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
 (SELECT count(*)::int FROM pg_policy p
  WHERE p.polrelid=c.oid AND p.polcmd='a') AS insert_policy_count
FROM pg_roles r
JOIN pg_class c ON c.oid='ai_task_bridge.b00106_owner_otp_issue_reservations'::regclass
LEFT JOIN pg_stat_ssl s ON s.pid=pg_backend_pid()
WHERE r.rolname=current_user`.trim();
export async function inspectB00106IssuerDirectConnection({client,syntheticTransport,table='ai_task_bridge.b00106_owner_otp_issue_reservations'}={}){
 if(!['ai_task_bridge.b00106_owner_otp_issue_reservations',
  'ai_task_bridge.v2_owner_nonce_intents'].includes(table))
  deny('SCOPED_TABLE_REQUIRED');
 if(!client||typeof client.query!=='function')
  deny('DEDICATED_CLIENT_REQUIRED');
 let transport;
 try{transport=inspectB00106IssuerTransport(client,{syntheticProof:
  syntheticTransport??(process.env.NODE_ENV==='test'?client.__b00106TestTlsProof:undefined)})}
 catch{deny('VERIFIED_CLIENT_TLS_REQUIRED')}
 let result;
 try{result=await client.query(B00106_ISSUER_READINESS_SQL.replace(
   'ai_task_bridge.b00106_owner_otp_issue_reservations',table))}
 catch{deny('POSTGRES_READINESS_UNAVAILABLE')}
 if(result?.rowCount!==1||result.rows?.length!==1)
  deny('ROLE_OR_TABLE_NOT_FOUND');
 const r=result.rows[0];
 const exactKeys=['actor','login','can_login','unprivileged','tls_active',
  'tls_version','rls_enabled','force_rls','can_insert','can_select',
  'can_update','can_delete','insert_policy_count'];
 if(Object.keys(r).sort().join('|')!==exactKeys.slice().sort().join('|'))
  deny('UNEXPECTED_READINESS_RESULT');
 // Supavisor terminates TLS on its client-facing hop. pg_stat_ssl
 // reports the pooler-to-Postgres hop, which can be plaintext even when
 // the Node client's TLSSocket was authenticated with a pinned CA.
 const observedBackendTls=r.tls_active===true&&
  ['TLSv1.2','TLSv1.3'].includes(r.tls_version);
 const poolerBackendAllowed=transport.mode==='SUPAVISOR_SESSION'&&
  r.tls_active===false&&r.tls_version===null;
 const eligible=r.actor===ROLE&&r.login===ROLE&&r.can_login===true&&
  r.unprivileged===true&&transport.clientTlsAuthenticated===true&&
  (observedBackendTls||poolerBackendAllowed)&&
  r.rls_enabled===true&&r.force_rls===true&&
  r.can_insert===true&&r.can_select===false&&
  r.can_update===false&&r.can_delete===false&&
  r.insert_policy_count===1;
 return Object.freeze({
  kind:'B00106_DIRECT_ISSUER_READ_ONLY_PREFLIGHT',
  eligibleForSeparateAuthenticatedWriter:eligible,
  directIssuerRoleObserved:r.actor===ROLE&&r.login===ROLE,
  tlsReportedByDatabase:r.tls_active===true,
  clientTlsAuthenticated:transport.clientTlsAuthenticated===true,
  clientTransportMode:transport.mode,
  poolerBackendTlsNotConfusedWithClientTls:poolerBackendAllowed,
  tlsCaPinAuthenticatedByThisModule:false,
  proofFromAuthenticatedClientOnly:false,
  ownerGoogleAuthenticated:false,reviewerProvenanceAuthenticated:false,
  issueOtpAuthorized:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsLease:false,grantsExecution:false,grantsAck:false,
  releaseDecision:eligible?'NO_GO_OWNER_REVIEW_OTP_AND_DB_PROOF_REQUIRED':
   'NO_GO_DIRECT_ISSUER_LOGIN_TLS_RLS_NOT_READY'
 });
}
