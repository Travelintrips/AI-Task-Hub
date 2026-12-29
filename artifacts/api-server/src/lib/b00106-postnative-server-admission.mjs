// CST-DEV B001-06: server-internal, read-only correlation of independently
// signed new-generation evidence with a fresh, dedicated TLS/RLS PG reader.
// Not mounted as an HTTP route. No claim, result, ACK, nonce consumption or
// private key access. The installed runtime remains default NO_GO.
import {loadB00106PostnativeServerTrust} from './b00106-postnative-server-trust.mjs';
import {readB00106PostnativeDbFacts} from './b00106-postnative-independent-db-reader.mjs';
import {verifyPostnativeSignedProvenance} from
 '../../../../scripts/dev/b00106-postnative-signed-provenance.mjs';

const deny=reason=>{throw Error('B00106_POSTNATIVE_SERVER_ADMISSION_'+reason)};
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...keys].sort().join('|');

/**
 * Always read the database itself; accept no caller-supplied readback.
 *
 * A client must already be a direct TLS PostgreSQL connection dedicated to
 * ai_task_b00106_observer_dev. readB00106PostnativeDbFacts independently
 * checks session_user, current_user, TLS, privileges, scoped RLS, read-only
 * transaction and exact 11/13-event chronology.
 *
 * In synthetic CI only, allow disposable trust/fact reader hook functions.
 * Real runtime must use the fixed trust/reader implementations.
 */
export async function inspectB00106PostnativeServerEvidence({
 client,evidence,nativeAttestation,custodianAttestation,
 now=Date.now(),syntheticTrustLoader,syntheticReadFacts
}={}){
 if(!Number.isSafeInteger(now)||now<0||
    !client||typeof client.query!=='function'||
    !exact(evidence,['observation','trajectory','instructionBytes',
      'releaseReadbackBytes','artifactBytes','originalBytes','witnessBytes'])||
    !nativeAttestation||!custodianAttestation)
   deny('CALLER_INPUT_NOT_SCOPED');
 const synthetic=process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development';
 if((syntheticTrustLoader!==undefined||syntheticReadFacts!==undefined)&&!synthetic)
   deny('SYNTHETIC_OVERRIDE_FORBIDDEN');
 if(syntheticTrustLoader!==undefined&&typeof syntheticTrustLoader!=='function'||
    syntheticReadFacts!==undefined&&typeof syntheticReadFacts!=='function')
   deny('SYNTHETIC_HOOK_INVALID');
 // Private trust material must never come from evidence. Load separately
 // reviewed root-owned public keys and a trusted fingerprint manifest.
 const loadTrust=syntheticTrustLoader??loadB00106PostnativeServerTrust;
 const readFacts=syntheticReadFacts??readB00106PostnativeDbFacts;
 const trust=loadTrust();
 if(trust?.environment!=='CST-DEV'||trust?.source!=='root-owned-fixed-manifest'||
    !trust.trustedPins||trust.releaseDecision!=='NO_GO')
   deny('SERVER_TRUST_UNAVAILABLE');
 let entered=false;
 try{
  entered=true;
  await client.query('BEGIN READ ONLY');
  // A dedicated reader queries current PostgreSQL state, not an untrusted
  // historical 3-claim snapshot or worker-supplied readback copy.
  const currentDbReadback=await readFacts(client,{now});
  if(!currentDbReadback||typeof currentDbReadback!=='object'||
     !Number.isFinite(Date.parse(currentDbReadback.observedAt))||
     Date.parse(currentDbReadback.observedAt)>now+5000||
     now-Date.parse(currentDbReadback.observedAt)>30000)
    deny('FRESH_DATABASE_CLOCK_UNVERIFIED');
  const verified=verifyPostnativeSignedProvenance({
   bundle:{...evidence,currentDbReadback},
   nativeAttestation,custodianAttestation,
   trustedPins:trust.trustedPins,now
  });
  if(verified.releaseDecision!=='NO_GO'||verified.workerFailureAccepted!==false||
     verified.receiverAckVerified!==false)
    deny('NONAUTHORIZING_PRECONDITION_BROKEN');
  return Object.freeze({
   kind:'B00106_POSTNATIVE_SERVER_READONLY_REVIEW',
   generationId:verified.generationId,
   nativeObserverSignatureVerified:true,
   independentCustodianSignatureVerified:true,
   rootOwnedPublicTrustLoaded:true,
   dedicatedReaderEvidenceChecked:syntheticReadFacts===undefined,
   testOnlyFixtureUsed:syntheticReadFacts!==undefined||syntheticTrustLoader!==undefined,
   lastReadbackFresh:true,
   stableClaimFactsBound:true,
   signedNonceValidatedButNotConsumed:true,
   dbMutationCount:0,
   grantWorkerFailure:false,receiverAckVerified:false,
   grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
   releaseDecision:'NO_GO'
  });
 }finally{
  // Never COMMIT this review; malformed evidence must close the read-only
  // snapshot. Fail closed if ROLLBACK itself fails.
  if(entered)await client.query('ROLLBACK');
 }
}
