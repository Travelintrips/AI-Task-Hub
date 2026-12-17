// CST-DEV B001-06 local QA only. This reads a saved OpenClaw CLI result,
// demonstrates source-only receipt minting with an EPHEMERAL key in memory,
// and never installs trust roots, emits secrets/receipts or opens execution.
// A JSON file by itself does NOT prove authenticated CLI provenance.
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {issueB00106ReviewReceiptFromCliSource} from '../../artifacts/api-server/src/lib/b00106-openclaw-review-origin.mjs';
import {verifyB00106OpenClawReviewReceipt} from '../../artifacts/api-server/src/lib/b00106-openclaw-review-receipt.mjs';
export function localReviewOriginQa({cli,sha256,nowMs=Date.now(),exitCode=0}={}){
 const serverReviewSecretBase64url=randomBytes(32).toString('base64url');
 const r=issueB00106ReviewReceiptFromCliSource({
  cli,expectedSourceCommit:sha256,nowMs,exitCode,serverReviewSecretBase64url
 });
 const verified=verifyB00106OpenClawReviewReceipt({
  review:r.review,receipt:r.receipt,nowMs,serverReviewSecretBase64url
 });
 if(!verified.cryptographicReceiptMacMatched||r.grantsClaim||r.ownerConsentRecorded)
  throw Error('B00106_REVIEW_QA_FAIL_CLOSED');
 return Object.freeze({kind:'B00106_OPENCLAW_REVIEW_ORIGIN_LOCAL_QA',
  runId:r.review.reviewRunId,sourceSha256:sha256,
  sourceFieldsAndReceiptHmacVerified:true,
  sourceAuthenticityProven:false,ephemeralKeyPersisted:false,
  ownerApprovalRecorded:false,grantsClaim:false,
  releaseDecision:'NO_GO'});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const [path,sha256]=process.argv.slice(2);
 if(!path||!sha256)throw Error('REVIEW_RESULT_FILE_AND_SHA256_REQUIRED');
 const cli=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
 const result=localReviewOriginQa({cli,sha256});
 process.stdout.write(JSON.stringify(result)+'\n');
}
