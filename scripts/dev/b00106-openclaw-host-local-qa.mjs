// Windows DELL local-only source QA. No server secret is persisted or printed.
// Do not connect this to an HTTP route or claim worker. DEV source-only.
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {captureB00106ReviewFromHost} from '../../artifacts/api-server/src/lib/b00106-openclaw-host-capture.mjs';
if(process.platform!=='win32'||!process.env.APPDATA||!process.env.USERPROFILE)
 throw Error('WINDOWS_DELL_QA_ONLY');
const root=resolve(import.meta.dirname,'../..');
const sourcePath=join(root,'artifacts','api-server','src','lib','b00106-openclaw-host-capture.mjs');
const openclawEntrypoint=join(process.env.APPDATA,'npm','node_modules','openclaw','openclaw.mjs');
const cliNodeExecutable=join(process.env.USERPROFILE,'.openclaw','tools','cli-node','tools','node','node.exe');
const sha=(path)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const sourceSha256=sha(sourcePath);
const cliNodeSha256=sha(cliNodeExecutable);
const openclawEntrypointSha256=sha(openclawEntrypoint);
const secret=randomBytes(32).toString('base64url');
const result=await captureB00106ReviewFromHost({
 sourcePath,sourceSha256,openclawEntrypoint,cliNodeExecutable,
 cliNodeSha256,openclawEntrypointSha256,
 serverReviewSecretBase64url:secret,timeoutMs:120000
});
if(result.grantsClaim!==false||result.ownerApproved!==false||
 result.hostExecutableProvenTrustedByOs!==false||result.releaseDecision!=='NO_GO_HOST_OS_AND_OWNER_NOT_ATTESTED')
 throw Error('B00106_REVIEW_HOST_FAIL_CLOSED');
process.stdout.write(JSON.stringify({
 kind:'B00106_OPENCLAW_HOST_LOCAL_QA',sourceSha256,runId:result.review.reviewRunId,
 localProcessInvocationCompleted:true,hostTrustAttested:false,
 ownerApproved:false,grantsClaim:false,releaseDecision:'NO_GO'
})+'\n');
