// CST-DEV B001-06 signer core: offline ONLY, never an OS identity attestation.
// Requires a caller-supplied signing capability; NEVER reads a private key,
// opens a port, writes a receipt, grants claims or enables a worker.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
const fail=x=>{throw Error('B00106_CUSTODIAN_OFFLINE_SIGNER_'+x)};
export async function signB00106CustodianOffline({event,signBytes,publicKeyPem}={}){
 if(typeof signBytes!=='function')fail('CAPABILITY_REQUIRED');
 let key;
 try{key=createPublicKey(publicKeyPem)}catch{fail('PUBLIC_KEY_INVALID')}
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')fail('ED25519_REQUIRED');
 // The exact domain-separated event contract is enforced by the verifier.
 // Snapshot first: an async signing capability cannot race and change fields
 // between the signed bytes and the event returned to the caller.
 let signed;
 try{signed=structuredClone(event)}catch{fail('EVENT_NOT_CLONEABLE')}
 const bytes=b00106V2ConsentSigningBytes('custodian',signed);
 if(signed.payload.authProof.signature!==null)fail('SIGNATURE_SLOT_MUST_BE_NULL');
 const result=await signBytes(Buffer.from(bytes));
 if(!Buffer.isBuffer(result)||result.length!==64||!verify(null,bytes,key,result))
  fail('SIGNING_CAPABILITY_MISMATCH');
 signed.payload.authProof.signature=result.toString('base64url');
 return Object.freeze({
  kind:'B00106_CUSTODIAN_OFFLINE_SIGNATURE_FIXTURE',
  signedEvent:signed,signingPayloadSha256:createHash('sha256').update(bytes).digest('hex'),
  // Verification of a signature is NOT proof of exclusive OS key custody.
  osPrincipalAuthenticated:false,independentCustodyAuthenticated:false,
  trustRootInstalled:false,receiptWritten:false,ownerApproved:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO_OS_CUSTODY_UNPROVEN'
 });
}
