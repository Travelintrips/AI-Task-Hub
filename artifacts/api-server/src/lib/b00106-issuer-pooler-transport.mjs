// B001-06 CST-DEV: distinguish client→Supavisor TLS from the
// Supavisor→PostgreSQL backend hop reported by pg_stat_ssl.
// Only a Node TLS socket with a validated peer is considered trusted.
// No approval, DB role creation, grant, HTTP route or OTP issuance here.
import {TLSSocket} from 'node:tls';
const fail=x=>{throw Error('B00106_ISSUER_TRANSPORT_'+x)};
export const ISSUER_ROLE='ai_task_b00106_v2_owner_issuer_dev';
export const DEV_PROJECT='xssrfshdrtdfupgqwfdw';
const HOST=/^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/;
export function classifyB00106IssuerEndpoint({host,port,user}={}){
 if(typeof host!=='string'||!HOST.test(host)||!Number.isInteger(port))
  fail('PINNED_ENDPOINT_REQUIRED');
 if(host.endsWith('.pooler.supabase.com')){
  if(port!==5432||user!==ISSUER_ROLE+'.'+DEV_PROJECT)
   fail('SUPAVISOR_SESSION_ROLE_OR_PORT_MISMATCH');
  return 'SUPAVISOR_SESSION';
 }
 if(user!==ISSUER_ROLE||port<1||port>65535)
  fail('DIRECT_ROLE_OR_PORT_MISMATCH');
 // Direct may be DEV database host or local disposable test instance.
 if(host!=='db.'+DEV_PROJECT+'.supabase.co'&&
    host!=='127.0.0.1'&&host!=='localhost')
  fail('DIRECT_ENDPOINT_NOT_ALLOWED');
 return 'DIRECT';
}
/** Actual pg.Client after connect: no browser/JSON evidence can fabricate
 * the TLSSocket instance or its authorized peer in a real process.
 * However, application secrets/CA still require trusted provisioning.
 */
export function inspectB00106IssuerTransport(client,{syntheticProof}={}){
 if(syntheticProof!==undefined){
  if(process.env.NODE_ENV!=='test')fail('SYNTHETIC_TRANSPORT_DENIED');
  if(!syntheticProof||!['DIRECT','SUPAVISOR_SESSION'].includes(syntheticProof.mode)||
     syntheticProof.clientTlsAuthenticated!==true)
   fail('INVALID_SYNTHETIC_PROOF');
  return Object.freeze({...syntheticProof,
   independentOwnerApproved:false,grantsClaim:false});
 }
 const cfg=client?.connectionParameters;
 const mode=classifyB00106IssuerEndpoint(cfg);
 const stream=client?.connection?.stream;
 const ssl=cfg?.ssl;
 if(!(stream instanceof TLSSocket)||stream.encrypted!==true||
    stream.authorized!==true||stream.destroyed===true||
    typeof stream.getProtocol!=='function'||
    !['TLSv1.2','TLSv1.3'].includes(stream.getProtocol())||
    typeof stream.getPeerCertificate!=='function'||
    !stream.getPeerCertificate()?.raw||
    ssl?.rejectUnauthorized!==true||
    !ssl.ca||typeof ssl.servername!=='string'||
    ssl.servername.length<3)
  fail('AUTHENTICATED_CLIENT_TLS_REQUIRED');
 return Object.freeze({
  kind:'B00106_NODEPG_VERIFIED_CLIENT_TLS',
  mode,clientTlsAuthenticated:true,
  authenticatedTlsVersion:stream.getProtocol(),
  observedBackendTlsViaPgStatSsl:false,
  ownerApprovalRecorded:false,grantsClaim:false,
  releaseDecision:'NO_GO_REAL_OWNER_REVIEW_AND_ISSUER_AUTH_REQUIRED'
 });
}
