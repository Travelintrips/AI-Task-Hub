// CST-DEV B001-06: SOURCE-ONLY extraction of OpenClaw CLI review provenance.
// This module validates a CLI result's internal linkage and signs a short
// server-HMAC receipt. It CANNOT authenticate the OS process, CLI credentials,
// terminal execution, or independent reviewer by inspecting JSON alone.
// Never accept CLI result or HMAC secret directly from a browser request.
import {createHash,createHmac} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {verifyB00106OpenClawReviewReceipt} from './b00106-openclaw-review-receipt.mjs';
const deny=x=>{throw Error('B00106_OPENCLAW_REVIEW_ORIGIN_'+x)};
const HEX=/^[a-f0-9]{40}$/;
const H64=/^[a-f0-9]{64}$/;
const DOMAIN='CST_DEV_B00106_OPENCLAW_ADVISORY_REVIEW_RECEIPT_V1\n';
const EXACT=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const ACTOR='cst-engineering-reviewer';
export function inspectCliReview({cli,expectedSourceCommit,nowMs,exitCode}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)deny('TRUSTED_CLOCK_REQUIRED');
 if(!H64.test(expectedSourceCommit))deny('EXACT_SOURCE_SHA256_REQUIRED');
 // The target reviewed SHA here is SHA-256 of source bundle; Git SHA-1 is not
 // interchangeable. The host must independently pin the bundle content.
 if(exitCode!==0||!cli||cli.status!=='ok'||cli.summary!=='completed'||
    typeof cli.runId!=='string'||!/^[a-f0-9-]{36}$/.test(cli.runId)||
    !Array.isArray(cli.result?.payloads)||cli.result.payloads.length!==1||
    typeof cli.result.payloads[0]?.text!=='string'||
    cli.result.meta?.agentMeta?.terminalReceipt?.runId!==cli.runId||
    cli.result.meta?.agentMeta?.terminalReceipt?.terminalDisposition!=='visible'||
    cli.result.meta?.agentMeta?.terminalReceipt?.successfulToolNames?.includes('read')!==true||
    cli.result.meta?.aborted!==false)
  deny('TRUSTED_CLI_RESULT_NOT_PROVEN');
 const response=cli.result.payloads[0].text;
 // Explicit, single, line-delimited output. No acceptance of a narrative
 // merely saying PASS or repeating an unverified model-claimed provenance.
 const lines=response.split(/\r?\n/).map(s=>s.trimEnd()).filter(Boolean);
 const sourceLine='B00106_REVIEW_SOURCE_SHA256='+expectedSourceCommit;
 const expectedLines=[sourceLine,'B00106_REVIEW_AGENT='+ACTOR,
  'B00106_REVIEW_SCOPE=SOURCE_ONLY',
  'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
  'FORMAL_GITHUB_APPROVAL=false',
  'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false'];
 if(lines.length!==expectedLines.length||
    lines.some((line,i)=>line!==expectedLines[i]))
  deny('EXACT_SOURCE_REVIEW_STATEMENT_REQUIRED');
 const review=Object.freeze({
  reviewer:ACTOR,reviewRunId:cli.runId,scope:'SOURCE_ONLY',
  sourceCommit:expectedSourceCommit,verdict:'PASS_SCOPED_SOURCE_ONLY'
 });
 return review;
}
export function issueB00106ReviewReceiptFromCliSource({
 cli,expectedSourceCommit,nowMs,exitCode,serverReviewSecretBase64url
}={}){
 const review=inspectCliReview({cli,expectedSourceCommit,nowMs,exitCode});
 if(typeof serverReviewSecretBase64url!=='string'||
    !/^[A-Za-z0-9_-]{43}$/.test(serverReviewSecretBase64url))
  deny('SERVER_SECRET_REQUIRED');
 const secret=Buffer.from(serverReviewSecretBase64url,'base64url');
 if(secret.length!==32||secret.toString('base64url')!==serverReviewSecretBase64url)
  deny('SERVER_SECRET_INVALID');
 const claims={
  kind:'B00106_OPENCLAW_REVIEW_HMAC_RECEIPT_V1',version:1,
  jobId:B006_RECLAIM_BRIDGE,reviewRunId:review.reviewRunId,
  sourceCommit:review.sourceCommit,
  reviewSha256:createHash('sha256').update(JSON.stringify(review)).digest('hex'),
  issuedAtMs:nowMs,expiresAtMs:nowMs+90000
 };
 const macBase64url=createHmac('sha256',secret)
  .update(DOMAIN+canonicalJson(claims)).digest('base64url');
 const receipt=Object.freeze({...claims,macBase64url});
 // Reuse the actual OTP-path verification contract; never mint a receipt
 // unless the same code path independently validates its structure and MAC.
 verifyB00106OpenClawReviewReceipt({
  review,receipt,nowMs,serverReviewSecretBase64url
 });
 return Object.freeze({
  kind:'B00106_OPENCLAW_REVIEW_SOURCE_RECEIPT_CANDIDATE',
  review,receipt,
  cliResultProvenanceInternallyConsistent:true,
  cliProcessAuthenticatedByThisModule:false,
  trustedHostCustodyProvenByThisModule:false,
  reviewerIndependentlyAuthenticated:false,
  ownerConsentRecorded:false,grantsClaim:false,grantsLease:false,
  grantsExecution:false,grantsAck:false,
  releaseDecision:'NO_GO_OPENCLAW_HOST_PROVENANCE_AND_OWNER_AUTH_NOT_BOUND'
 });
}
