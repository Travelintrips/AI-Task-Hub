// B001-06 read-only readiness check. Never elevate candidate host keys to trust.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const fail=x=>{throw Error('B00106_HOST_READINESS_'+x)};
const bools=['candidateAccountEnabled','nonExportableHardwareKeyProven',
 'actualCustodianOsTokenSignVerified','independentCustodianVerified',
 'ownerIssuerKeyAvailable','ownerConsentAuthenticated','trustRootEnrolled'];
export function inspectHostReadiness(record){
 if(!record||typeof record!=='object'||Array.isArray(record)||
    record.environment!=='CST-DEV'||record.algorithm!=='Ed25519')fail('WRONG_CONTEXT');
 for(const k of bools)if(typeof record[k]!=='boolean')fail('MISSING_TYPED_EVIDENCE_'+k);
 for(const k of ['grantsClaim','grantsExecution','grantsAck'])
  if(record[k]!==false)fail('UNAUTHORIZED_RELEASE_CLAIM');
 if(typeof record.releaseDecision!=='string'||!record.releaseDecision.startsWith('NO_GO'))
  fail('RELEASE_FENCE_MISSING');
 const missing=bools.filter(k=>record[k]!==true);
 return Object.freeze({kind:'B00106_CUSTODIAN_CANDIDATE_READINESS_READONLY',
  observedCandidateFlags:bools.length,
  missingRequiredEvidence:missing,
  candidateOnly:missing.length>0,
  hostTrustAuthorized:false,ownerConsentGranted:false,
  reviewerReadReceiptAuthorized:false,grantsClaim:false,grantsLease:false,
  grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO'});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3)fail('ONE_READONLY_FILE_REQUIRED');
  const record=JSON.parse(readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
  process.stdout.write(JSON.stringify(inspectHostReadiness(record))+'\n');
 }catch(e){process.stderr.write(JSON.stringify({kind:'B00106_HOST_READINESS_BLOCKED',
  reason:e?.message??'INVALID',releaseDecision:'NO_GO'})+'\n');
  process.exitCode=2}
}
