import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {captureHostChild} from './b00106-oc-host-process-capture.mjs';
const cwd=dirname(fileURLToPath(import.meta.url));
const sha=v=>createHash('sha256').update(v).digest('hex');
const opts=(args,extra={})=>({executable:process.execPath,cwd,args,timeoutMs:3000,...extra});
test('host captures exact launched child output and exit, never release',async()=>{
 const text='B00106_TEST_CHILD_READ';
 const result=await captureHostChild(opts(['-e',`process.stdout.write('${text}')`]));
 assert.equal(result.stdout.toString(),text);
 assert.equal(result.report.stdoutSha256,sha(Buffer.from(text)));
 assert.equal(result.report.exitCode,0);
 assert.equal(result.report.success,true);
 assert.ok(Number.isSafeInteger(result.report.pid)&&result.report.pid>0);
 assert.equal(result.report.executableSha256,sha((await import('node:fs')).readFileSync(process.execPath)));
 for(const prop of ['hostIdentityCryptographicallyAuthenticated','terminalReceiptValidated',
 'reviewerIndependentProven','sourceReadValidated','receiptMinted','grantsClaim',
 'grantsLease','grantsWorker','grantsAck'])assert.equal(result.report[prop],false,prop);
 assert.equal(result.report.releaseDecision,'NO_GO');
});
test('distinct host invocations are nonce-bound and stdout-digested',async()=>{
 const a=await captureHostChild(opts(['-e',"process.stdout.write('A')"]));
 const b=await captureHostChild(opts(['-e',"process.stdout.write('B')"]));
 assert.notEqual(a.report.nonce,b.report.nonce);
 assert.notEqual(a.report.argvSha256,b.report.argvSha256);
 assert.notEqual(a.report.stdoutSha256,b.report.stdoutSha256);
});
test('nonzero exit cannot be used as success',async()=>{
 await assert.rejects(captureHostChild(opts(['-e','process.exit(17)'])),/NONZERO_EXIT/);
});
test('timeout is fail closed and stops child',async()=>{
 await assert.rejects(captureHostChild(opts(['-e','setInterval(()=>{},1000)'],{timeoutMs:200})),/TIMEOUT/);
});
test('oversized output fails closed',async()=>{
 await assert.rejects(captureHostChild(opts(['-e',"process.stdout.write('x'.repeat(2000))"],{maxOutputBytes:256})),/OUTPUT_LIMIT/);
});
test('reject invalid executable and shell-like unstructured input',async()=>{
 await assert.rejects(captureHostChild(opts(['-e','1'],{executable:'cmd /c anything'})));
 await assert.rejects(captureHostChild(opts(['-e','1'],{maxOutputBytes:32})),/INVALID_CONFIGURATION/);
 await assert.rejects(captureHostChild({...opts(['-e','1']),args:['ok',7]}),/INVALID_CONFIGURATION/);
});

test('optional externally supplied nonce is exact and malformed values fail closed',async()=>{
 const challengeNonce=randomUUID();
 const result=await captureHostChild(opts(['-e',"process.stdout.write('ok')"],{challengeNonce}));
 assert.equal(result.report.nonce,challengeNonce);
 assert.equal(result.report.releaseDecision,'NO_GO');
 for(const invalid of ['', 'invalid', '00000000-0000-0000-0000-000000000000', 42, null]){
  await assert.rejects(captureHostChild(opts(['-e',"process.stdout.write('ok')"],{challengeNonce:invalid})),
   /CHALLENGE_NONCE_INVALID/);
 }
});
