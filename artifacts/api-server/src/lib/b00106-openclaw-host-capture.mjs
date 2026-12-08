// B001-06 CST-DEV: direct host-executed OpenClaw review capture, SOURCE-ONLY.
// Do not expose as HTTP route. No owner email, DB writes, approval, release.
// The host must own the executable path, workspace, and server secret; this
// module cannot prove OS custodian independence or remote agent provenance.
import {execFile as runFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync,lstatSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {resolve,isAbsolute,join} from 'node:path';
import {issueB00106ReviewReceiptFromCliSource} from './b00106-openclaw-review-origin.mjs';
const execFile=promisify(runFile);
const deny=x=>{throw Error('B00106_HOST_OPENCLAW_REVIEW_'+x)};
const HEX=/^[a-f0-9]{64}$/;
export async function captureB00106ReviewFromHost({
 sourcePath,sourceSha256,cliNodeExecutable,cliNodeSha256,
 openclawEntrypoint,openclawEntrypointSha256,
 serverReviewSecretBase64url,nowMs=Date.now(),timeoutMs=120000,
 // Only source-level tests may inject this; production invocation uses execFile.
 invoke
}={}){
 if(process.env.NODE_ENV!=='test'&&invoke!==undefined)
  deny('TEST_INJECTION_FORBIDDEN');
 if(typeof sourcePath!=='string'||!isAbsolute(sourcePath)||
    typeof cliNodeExecutable!=='string'||!isAbsolute(cliNodeExecutable)||
    typeof openclawEntrypoint!=='string'||!isAbsolute(openclawEntrypoint)||
    !HEX.test(sourceSha256)||!HEX.test(cliNodeSha256)||
    !HEX.test(openclawEntrypointSha256)||
    !Number.isSafeInteger(nowMs)||nowMs<=0||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000)
  deny('SERVER_PINNED_PATHS_AND_CLOCK_REQUIRED');
 const paths=[sourcePath,cliNodeExecutable,openclawEntrypoint].map(p=>resolve(p));
 for(const p of paths){
  let stat;try{stat=lstatSync(p)}catch{deny('PINNED_FILE_MISSING')}
  if(!stat.isFile()||stat.isSymbolicLink())deny('SYMLINK_OR_NONFILE_DENIED');
 }
 const hash=(path)=>createHash('sha256').update(readFileSync(path)).digest('hex');
 const verifyPins=()=>{
  if(hash(paths[0])!==sourceSha256)deny('SOURCE_PIN_MISMATCH');
  if(hash(paths[1])!==cliNodeSha256||hash(paths[2])!==openclawEntrypointSha256)
   deny('EXECUTABLE_PIN_MISMATCH');
 };
 verifyPins();
 // Keep the actual reviewed bytes in a fresh, restricted per-invocation
 // snapshot. This prevents a swap-and-restore of the original checkout from
 // changing WHAT the reviewer reads. It is NOT an OS identity attestation.
 const reviewDir=mkdtempSync(join(tmpdir(),'b00106-review-source-'));
 const reviewSource=join(reviewDir,'review-source.mjs');
 try{
  const bytes=readFileSync(paths[0]);
  if(createHash('sha256').update(bytes).digest('hex')!==sourceSha256)
   deny('SOURCE_PIN_MISMATCH');
  writeFileSync(reviewSource,bytes,{flag:'wx',mode:0o400});
  if(hash(reviewSource)!==sourceSha256)deny('REVIEW_SNAPSHOT_PIN_MISMATCH');
 const msg=[
  'CST-DEV B001-06: independent READ-ONLY security code review; do not edit, run, sign or approve anything.',
  'Use ONLY the native read tool (no exec, shell, write, fetch, or other tool) on this exact pinned review snapshot: '+reviewSource,
  'The read tool may paginate large files. Continue reading from the reported next offset, using up to SIX read calls on the SAME pinned file.',
  'Never ask for another user confirmation just to read the rest of this file. If the source cannot be fully read within six read calls, return NO_GO_SOURCE_REVIEW.',
  'Inspect actual source content and security properties, not just this instruction or its stated hash.',
  'Expected source SHA256: '+sourceSha256+'. The host verifies the bytes independently.',
  'Assess OTP binding, replay rejection, Owner Google/session checks, fail-closed behavior and side effects.',
  'The final answer is a machine-consumed protocol record, NOT a chat response.',
  'If and only if genuine source inspection finds no material source-level vulnerability, emit EXACTLY six plain-text lines:',
  'B00106_REVIEW_SOURCE_SHA256='+sourceSha256,
  'B00106_REVIEW_AGENT=cst-engineering-reviewer',
  'B00106_REVIEW_SCOPE=SOURCE_ONLY',
  'OPENCLAW_TECHNICAL_VERDICT=PASS_SCOPED_SOURCE_ONLY',
  'FORMAL_GITHUB_APPROVAL=false',
  'IMPLEMENTATION_MERGE_DEPLOY_PROD_AUTH=false',
  'OUTPUT RULE: no Markdown, no backticks, no code fence, no opening or closing prose, no bullets, no blank lines.',
  'The entire reply MUST contain only those six newline-delimited lines, starting with B00106_REVIEW_SOURCE_SHA256=.',
  'If source inspection is incomplete or reveals risk, respond NO_GO_SOURCE_REVIEW and findings; never emit PASS.',
  'This review cannot approve Owner consent, independently authenticate custody, deploy, claim, or ACK.'
 ].join('\n');
 // --local is required for the tool-using embedded agent. Do not use the
 // Gateway/model-completion route: it may not create a filesystem read receipt.
 const args=[paths[2],'agent','--local','--agent','cst-engineering-reviewer',
  '--message',msg,'--json','--timeout','120'];
 let result;
 try{
  result=invoke?
   await invoke({executable:paths[1],args:Object.freeze(args),timeoutMs}):
   await execFile(paths[1],args,{cwd:reviewDir,
    windowsHide:true,shell:false,timeout:timeoutMs,maxBuffer:1048576});
 }catch{deny('CLI_PROCESS_FAILED')}
 // Reject source or executable mutation while the child was running.
 // The private snapshot is independent of the mutable checkout path.
 if(hash(reviewSource)!==sourceSha256)deny('REVIEW_SNAPSHOT_CHANGED_DURING_REVIEW');
 if(hash(paths[0])!==sourceSha256)deny('SOURCE_CHANGED_DURING_REVIEW');
 if(hash(paths[1])!==cliNodeSha256||hash(paths[2])!==openclawEntrypointSha256)
  deny('EXECUTABLE_CHANGED_DURING_REVIEW');
 if(!result||typeof result.stdout!=='string'||result.stderr?.includes('Error:')===true)
  deny('CLI_OUTPUT_NOT_TRUSTED');
 let raw;try{raw=JSON.parse(result.stdout.replace(/^\uFEFF/,''))}catch{
  deny('CLI_JSON_INVALID');
 }
 // The real `openclaw agent --local --json` result is {payloads,meta}.
 // Older injected tests supplied {status,summary,runId,result} instead:
 // never trust those host-success fields from model/provider output.
 const topKeys=raw&&typeof raw==='object'&&!Array.isArray(raw)?
  Object.keys(raw).sort().join('|'):'';
 const summary=raw?.meta?.toolSummary;
 const terminal=raw?.meta?.agentMeta?.terminalReceipt;
 if(topKeys!=='meta|payloads'||
    raw.meta?.agentMeta?.agentHarnessId!=='openclaw'||
    raw.meta?.aborted!==false||raw.meta?.replayInvalid===true||
    !Number.isInteger(summary?.calls)||summary.calls<1||summary.calls>6||
    summary?.failures!==0||
    !Array.isArray(summary?.tools)||summary.tools.length!==1||
    summary.tools[0]!=='read'||
    !Array.isArray(terminal?.successfulToolNames)||
    terminal.successfulToolNames.length<1||
    terminal.successfulToolNames.length>6||
    !terminal.successfulToolNames.every(name=>name==='read'))
  deny('RAW_LOCAL_CLI_READ_RECEIPT_REQUIRED');
 // The host knows that its own execFile completed with exit code 0; the
 // raw model output never supplies host process status or runId authority.
 const cli={status:'ok',summary:'completed',runId:terminal.runId,result:raw};
 const receipt=issueB00106ReviewReceiptFromCliSource({
  cli,expectedSourceCommit:sourceSha256,nowMs,exitCode:0,
  serverReviewSecretBase64url
 });
 return Object.freeze({
  kind:'B00106_HOST_EXECUTED_REVIEW_SOURCE_PRECHECK',
  review:receipt.review,receipt:receipt.receipt,
  localProcessInvocationCompleted:true,
  sourcePinnedBeforeAndAfter:true,executablesPinnedBeforeAndAfter:true,
  hostExecutableProvenTrustedByOs:false,
  independentReviewerProven:false,
  ownerApproved:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_HOST_OS_AND_OWNER_NOT_ATTESTED'
 });
 }finally{
  rmSync(reviewDir,{recursive:true,force:true});
 }
}
