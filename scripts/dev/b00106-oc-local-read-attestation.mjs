// B001-06 LOCAL-FIRST forensic check. Evidence is UNTRUSTED and cannot
// authenticate the host, reviewer, or mint a release / HMAC receipt.
// Evaluate a pinned source file, model bridge log and host CLI result together.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const fail=reason=>{throw Error('B00106_LOCAL_READ_'+reason)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const H64=/^[a-f0-9]{64}$/;
function obj(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)}
export function inspectLocalSourceRead({sourceBytes,bridgeEvents,cli,expectedSha256}={}){
 if(!Buffer.isBuffer(sourceBytes)||sourceBytes.length===0||sourceBytes.length>1048576)fail('SOURCE_REQUIRED');
 if(!H64.test(expectedSha256)||sha(sourceBytes)!==expectedSha256)fail('SOURCE_DIGEST_MISMATCH');
 if(!Array.isArray(bridgeEvents)||bridgeEvents.length!==4||!bridgeEvents.every(obj))fail('BRIDGE_SHAPE_INVALID');
 const [request,modelRead,toolResponse,modelFinish]=bridgeEvents;
 if(request.stage!=='received_openclaw'||request.afterRead!==false||
    !Array.isArray(request.tools)||!request.tools.includes('read')||
    modelRead.stage!=='ollama_response'||modelRead.done!==true||
    !Array.isArray(modelRead.calls)||modelRead.calls.length!==1||
    modelRead.calls[0]?.name!=='read')fail('MODEL_READ_NOT_PROVEN');
 let args;try{args=JSON.parse(modelRead.calls[0].arguments)}catch{fail('MODEL_ARGUMENTS_INVALID')}
 if(!obj(args)||Object.keys(args).length!==1||args.path!=='review-source.mjs')
  fail('MODEL_PATH_NOT_PINNED');
 if(toolResponse.stage!=='received_openclaw'||toolResponse.afterRead!==true||
    !Array.isArray(toolResponse.tools)||!toolResponse.tools.includes('read')||
    toolResponse.toolSha256!==expectedSha256||toolResponse.id===request.id)
   fail('TOOL_READ_NOT_PROVEN');
 if(modelFinish.stage!=='ollama_response'||modelFinish.done!==true||
    !Array.isArray(modelFinish.calls)||modelFinish.calls.length!==0||
    modelFinish.id!==toolResponse.id)fail('MODEL_FINISH_NOT_PROVEN');
 if(modelRead.id!==request.id||!Number.isSafeInteger(request.id)||
    !Number.isSafeInteger(toolResponse.id)||toolResponse.id<=request.id)fail('TURN_LINKAGE_INVALID');
 if(!obj(cli)||cli.ok!==true||cli.status!=='ok'||typeof cli.sessionId!=='string'||
    !/^[a-f0-9]{8}-[a-f0-9-]{27,}$/.test(cli.sessionId)||
    cli.toolSummary?.calls!==1||cli.toolSummary?.failures!==0||
    JSON.stringify(cli.toolSummary.tools)!=='["read"]'||cli.codeModeEngaged!==false)
   fail('CLI_TOOL_SUMMARY_INVALID');
 return Object.freeze({
  kind:'B00106_LOCAL_SOURCE_READ_FORENSIC_QA',
  sourceSha256:expectedSha256,readToolObserved:true,
  actualModelIdentityHostAuthenticated:false,
  sourceReadCapturedByUntrustedLocalBridge:true,
  cliSourceAuthenticityProven:false,
  reviewerIndependentlyAuthenticated:false,
  exactSixLineAdvisoryReviewProven:false,
  trustedHostReceiptMinted:false,
  ownerConsentRecorded:false,grantsClaim:false,grantsLease:false,
  grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO'
 });
}
export function decodeCapturedCli(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<2)fail('CLI_BYTES_REQUIRED');
 const text=buffer[0]===0xff&&buffer[1]===0xfe?
   buffer.subarray(2).toString('utf16le'):
   buffer.toString('utf8').replace(/^\uFEFF/,'');
 try{return JSON.parse(text)}catch{fail('CLI_ENCODING_OR_JSON_INVALID')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [source,events,cliFile,expectedSha256]=process.argv.slice(2);
  if(!source||!events||!cliFile||!expectedSha256||process.argv.length!==6)
   fail('FOUR_ARGUMENTS_REQUIRED');
  const bridgeEvents=readFileSync(events,'utf8').trim().split(/\r?\n/).map(JSON.parse);
  const result=inspectLocalSourceRead({sourceBytes:readFileSync(source),
    bridgeEvents,cli:decodeCapturedCli(readFileSync(cliFile)),expectedSha256});
  process.stdout.write(JSON.stringify(result)+'\n');
 }catch(e){process.stderr.write(JSON.stringify({
  kind:'B00106_LOCAL_SOURCE_READ_BLOCKED',reason:e?.message||'INVALID',
  releaseDecision:'NO_GO'})+'\n');process.exitCode=2}
}
