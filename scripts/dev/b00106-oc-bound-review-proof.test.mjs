import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureHostChild} from './b00106-oc-host-process-capture.mjs';
import {hostCaptureSigningBytes} from './b00106-oc-host-capture-signature.mjs';
import {inspectBoundLocalReview} from './b00106-oc-bound-review-proof.mjs';
const cwd=dirname(fileURLToPath(import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const src=Buffer.from('sample pinned source','utf8'),expectedSha256=sha(src);
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const trustedPublicKeyPem=publicKey.export({format:'pem',type:'spki'});
const trustedSpkiSha256=sha(publicKey.export({format:'der',type:'spki'}));
const session='c4f7daef-2c8f-4495-a5ed-821942cc8ce3';
const cli={ok:true,status:'ok',sessionId:session,codeModeEngaged:false,
 toolSummary:{calls:1,tools:['read'],failures:0}};
const events=()=>[
 {id:1,stage:'received_openclaw',tools:['read'],afterRead:false},
 {id:1,stage:'ollama_response',calls:[{name:'read',arguments:'{"path":"review-source.mjs"}'}],done:true},
 {id:2,stage:'received_openclaw',tools:['read'],afterRead:true,toolSha256:expectedSha256},
 {id:2,stage:'ollama_response',calls:[],done:true}
];
async function fixture(){
 const bytes=Buffer.from(JSON.stringify(cli));
 const {report,stdout}=await captureHostChild({executable:process.execPath,cwd,
  args:['-e','process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"))',bytes.toString('base64')],
  timeoutMs:3000});
 assert.deepEqual(stdout,bytes);
 const signatureBase64url=sign(null,hostCaptureSigningBytes(report),privateKey).toString('base64url');
 return {sourceBytes:src,bridgeEvents:events(),cliStdoutBytes:stdout,hostCapture:report,
  signatureBase64url,trustedPublicKeyPem,trustedSpkiSha256,expectedSha256};
}
test('bound local output verifies with ephemeral pin but never authorizes receipt',async()=>{
 const a=await fixture(),r=inspectBoundLocalReview(a);
 assert.equal(r.signedHostCaptureVerified,true);
 assert.equal(r.sourceReadQaVerified,true);
 for(const flag of ['bridgeLogSignedOrHostAuthenticated','reviewerIdentityTrusted',
   'sourceReviewVerdictAuthenticated','trustedHostReviewReceiptIssued','ownerConsentRecorded',
   'grantsClaim','grantsLease','grantsWorker','grantsAck'])assert.equal(r[flag],false);
 assert.equal(r.releaseDecision,'NO_GO');
});
test('substituted captured CLI stdout rejected even with valid signature for original',async()=>{
 const a=await fixture();
 a.cliStdoutBytes=Buffer.from(JSON.stringify({...cli,sessionId:'e4f7daef-2c8f-4495-a5ed-821942cc8ce3'}));
 assert.throws(()=>inspectBoundLocalReview(a),/HOST_STDOUT_DIGEST_MISMATCH/);
});
test('signature from other key is rejected by pinned key',async()=>{
 const a=await fixture();
 const alt=generateKeyPairSync('ed25519');
 a.signatureBase64url=sign(null,hostCaptureSigningBytes(a.hostCapture),alt.privateKey).toString('base64url');
 assert.throws(()=>inspectBoundLocalReview(a),/SIGNATURE_INVALID/);
});
test('changed source and fake bridge read are rejected',async()=>{
 const a=await fixture();
 assert.throws(()=>inspectBoundLocalReview({...a,sourceBytes:Buffer.from('changed')}),/SOURCE_DIGEST_MISMATCH/);
 const b=await fixture();b.bridgeEvents[2].toolSha256='b'.repeat(64);
 assert.throws(()=>inspectBoundLocalReview(b),/TOOL_READ_NOT_PROVEN/);
});
test('incorrect CLI tool count rejected even if independently captured and signed',async()=>{
 const a=await fixture();
 const wrong=Buffer.from(JSON.stringify({...cli,toolSummary:{calls:0,tools:[],failures:0}}));
 const {report,stdout}=await captureHostChild({executable:process.execPath,cwd,
  args:['-e','process.stdout.write(Buffer.from(process.argv[1], "base64").toString("utf8"))',wrong.toString('base64')],
  timeoutMs:3000});
 const signatureBase64url=sign(null,hostCaptureSigningBytes(report),privateKey).toString('base64url');
 assert.throws(()=>inspectBoundLocalReview({...a,hostCapture:report,cliStdoutBytes:stdout,signatureBase64url}),/CLI_TOOL_SUMMARY_INVALID/);
});
