// Fixture-only transaction orchestration. Does not create a pool, signer,
// credential, LOGIN session, worker or live grant. Trusted dependencies must
// come from the independent issuer process, never HTTP payload. A separately
// reviewed hosted connector + fresh Google-session verification is required.
import {createPrepareOnlyEvidenceProjector} from '../contract.mjs';
const error=code=>Object.assign(new Error(code),{code});
const fields=['subject','verified','expiresAtMs'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function createIsolatedPrepareIssuer({config,connect,verifyOperator,clock=Date.now}){
 if(typeof connect!=='function'||typeof verifyOperator!=='function')throw error('PREP_ISSUER_TRUST_DEPENDENCIES_REQUIRED');
 const project=createPrepareOnlyEvidenceProjector(config);
 return async function issue(envelope){
  const c=envelope?.claims;
  if(!Number.isInteger(c?.taskId)||c.taskId<=139||c.taskId>2147483647||
     typeof c?.ownerSubject!=='string')throw error('PREP_ISSUER_INVALID_REQUEST');
  const proof=await verifyOperator();
  if(!exact(proof,fields)||proof.verified!==true||proof.subject!==c.ownerSubject||
     !Number.isSafeInteger(proof.expiresAtMs)||proof.expiresAtMs<=clock())
   throw error('PREP_ISSUER_FRESH_OPERATOR_REQUIRED');
  const client=await connect();
  let begun=false,commitStarted=false,committed=false;
  try {
   await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');begun=true;
   const identity=await client.query("SELECT current_database() AS database,session_user AS session_role,current_user AS current_role,current_setting('transaction_isolation') AS isolation");
   const id=identity.rows?.[0];
   if(identity.rows?.length!==1||id?.database!=='gpt02_core_preparation_isolated'||
      id?.session_role!=='dev_gpt02_prepare_issuer'||id?.current_role!==id.session_role||id?.isolation!=='serializable')
     throw error('PREP_ISSUER_FIXTURE_IDENTITY_REQUIRED');
   const read=await client.query('SELECT gpt02_stage.prepare_issuer_facts($1,$2) AS facts',[c.taskId,c.ownerSubject]);
   if(read.rows?.length!==1||!read.rows[0]?.facts||proof.expiresAtMs<=clock())
    throw error('PREP_ISSUER_FRESH_FACTS_REQUIRED');
   // Do not trust a caller-supplied freshness field. The independent verifier
   // must bind the Google-backed operator to the claim's owner subject.
   const facts=read.rows[0].facts;
   if(Object.hasOwn(facts,'freshGoogleSuperAdmin'))throw error('PREP_ISSUER_UNTRUSTED_FRESHNESS');
   const result=project(envelope,{...facts,freshGoogleSuperAdmin:true},clock());
   if(!result.matched||!result.evidenceRow)throw error('PREP_ISSUER_SIGNATURE_OR_FACTS_DENIED');
   if(proof.expiresAtMs<=clock())throw error('PREP_ISSUER_FRESH_OPERATOR_REQUIRED');
   const persisted=await client.query('SELECT gpt02_stage.issue_prepare_evidence($1::jsonb) AS grant_id',[JSON.stringify(result.evidenceRow)]);
   if(persisted.rows?.length!==1||persisted.rows[0]?.grant_id!==result.evidenceRow.grant_id||
      proof.expiresAtMs<=clock()||Date.parse(result.evidenceRow.expires_at)<=clock())
    throw error('PREP_ISSUER_COMMIT_GUARD_DENIED');
   commitStarted=true;
   const receipt=await client.query('COMMIT');
   if(receipt?.command!=='COMMIT')throw error('PREP_ISSUER_COMMIT_UNKNOWN_NO_RETRY');
   committed=true;
   return Object.freeze({isolatedEvidenceCommitted:true,grantId:result.evidenceRow.grant_id,
     claimsSha256:result.evidenceRow.claims_sha256,leaseGranted:false,prepared:false,dispatchPermitted:false,finalAckVerified:false});
  }catch(e){
   if(commitStarted&&!committed)throw error('PREP_ISSUER_COMMIT_UNKNOWN_NO_RETRY');
   if(begun&&!committed)try{await client.query('ROLLBACK')}catch{throw error('PREP_ISSUER_ROLLBACK_UNKNOWN_NO_RETRY')}
   throw e;
  }finally{await client.release?.();}
 };
}
