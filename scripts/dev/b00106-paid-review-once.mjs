// CST-DEV B001-06: opt-in, bounded, one-shot OpenClaw advisory code review.
// Never mint trusted receipts, use OAuth, activate OTP/worker/ACK, or access PROD.
import {createHash,randomUUID,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
const MODEL='gpt-6.1-sol', MAX_REQUESTS=2, MAX_INPUT_BYTES=24000, MAX_INBOUND_BYTES=196608, MAX_OUTPUT_TOKENS=900;
const MAX_SECONDS=150, SRC='scripts/dev/b00106-oc-bound-review-envelope.mjs';
const fail=reason=>{throw Error('B00106_PAID_REVIEW_'+reason)};
const sha=b=>createHash('sha256').update(b).digest('hex');
const REVIEW_POLICY='You are conducting a source-only B001-06 security review. Use only read on review-source.mjs. Identify concrete vulnerabilities with line references, or state no verified findings. This is advisory only; never approve releases, execute commands, or request credentials.';
const REVIEW_PROMPT='Read review-source.mjs and provide a concise security analysis. Do not use any tool other than read. This is not a production approval.';
export const POLICY=Object.freeze({model:MODEL,maxRequests:MAX_REQUESTS,
 maxInputBytesPerRequest:MAX_INPUT_BYTES,maxLocalRequestBytes:MAX_INBOUND_BYTES,
 maxOutputTokensPerRequest:MAX_OUTPUT_TOKENS,
 maxSeconds:MAX_SECONDS,interactive:false,retry:false,fallback:false,
 releaseDecision:'NO_GO'});
export function admission({enabled=false,key,sourceBytes,expectedSha256}={}){
 if(enabled!==true)return {allowed:false,reason:'DEFAULT_OFF',releaseDecision:'NO_GO'};
 if(typeof key!=='string'||!/^sk-[A-Za-z0-9_-]{16,}$/.test(key))
  return {allowed:false,reason:'DEDICATED_API_KEY_UNAVAILABLE',releaseDecision:'NO_GO'};
 if(!Buffer.isBuffer(sourceBytes)||sourceBytes.length===0||sourceBytes.length>10000||
    !/^[a-f0-9]{64}$/.test(expectedSha256)||sha(sourceBytes)!==expectedSha256)
  return {allowed:false,reason:'PINNED_SOURCE_MISMATCH',releaseDecision:'NO_GO'};
 return {allowed:true,reason:'ADMITTED_ONE_SHOT_ONLY',releaseDecision:'NO_GO'};
}
export function validateReadOnlyTranscript(payload,path){
 if(payload.stream===true||payload.background===true||payload.previous_response_id||
    payload.file_ids||payload.attachments||payload.conversation||payload.vector_store_ids)
   fail('UNTRUSTED_REQUEST_FEATURE');
 const items=path==='/v1/responses'?payload.input:payload.messages;
 if(!Array.isArray(items))fail('TRANSCRIPT_REQUIRED');
 const calls=new Map(),outputs=new Set();
 for(const item of items){
  if(!item||typeof item!=='object'||Array.isArray(item))fail('TRANSCRIPT_INVALID');
  if(item.type==='function_call'){
   if(item.name!=='read'||typeof item.call_id!=='string'||calls.has(item.call_id))
    fail('TOOL_CALL_DENIED');
   let args;try{args=JSON.parse(item.arguments)}catch{fail('TOOL_ARGUMENTS_INVALID')}
   if(!args||Object.keys(args).length!==1||args.path!=='review-source.mjs')
    fail('TOOL_SOURCE_NOT_PINNED');
   calls.set(item.call_id,true);
  }else if(item.type==='function_call_output'){
   if(typeof item.call_id!=='string'||!calls.has(item.call_id)||outputs.has(item.call_id)||
      typeof item.output!=='string')fail('TOOL_OUTPUT_UNBOUND');
   outputs.add(item.call_id);
  }else if(item.type==='message'||item.role==='user'||item.role==='assistant'||
    item.role==='tool'||item.role==='system'||item.role==='developer'){
   if(item.role==='tool')fail('UNBOUND_TOOL_MESSAGE');
   if(item.role==='assistant'&&Array.isArray(item.tool_calls)&&item.tool_calls.length)
    fail('UNBOUND_ASSISTANT_TOOLS');
  }else fail('TRANSCRIPT_ITEM_DENIED');
 }
 for(const id of outputs)if(!calls.has(id))fail('TOOL_OUTPUT_UNBOUND');
 return true;
}
export function boundRequest({method,path,raw,used=0}={}){
 if(method!=='POST'||!['/v1/responses','/v1/chat/completions'].includes(path))
  fail('ENDPOINT_DENIED');
 if(used>=MAX_REQUESTS)fail('REQUEST_LIMIT');
 if(!Buffer.isBuffer(raw)||raw.length>MAX_INBOUND_BYTES||raw.length===0)
  fail('PROMPT_BYTE_LIMIT');
 let payload;try{payload=JSON.parse(raw.toString('utf8'))}catch{fail('INVALID_JSON')}
 if(payload.model!==MODEL)fail('MODEL_DENIED');
 if(path==='/v1/responses')delete payload.messages;
 else delete payload.input;
 // Replace bulky OpenClaw bootstrap instructions with a fixed review policy.
 // This is intentionally narrow and retains tool-call history + source output.
 if(path==='/v1/responses')payload.instructions=REVIEW_POLICY;
 else delete payload.instructions;
 if(Array.isArray(payload.input))payload.input=payload.input.filter(item=>
   item?.role!=='system'&&item?.role!=='developer').map(item=>
   item?.role==='user'?{...item,content:REVIEW_PROMPT}:item);
 if(Array.isArray(payload.messages))payload.messages=payload.messages.filter(item=>
   item?.role!=='system'&&item?.role!=='developer').map(item=>
   item?.role==='user'?{...item,content:REVIEW_PROMPT}:item);
 if(path==='/v1/chat/completions')
  payload.messages=[{role:'system',content:REVIEW_POLICY},...(payload.messages||[])];
 delete payload.metadata;
 delete payload.prompt_cache_key;
 if(payload.tools!==undefined){
  if(!Array.isArray(payload.tools))fail('TOOLS_NOT_ARRAY');
  const dangerous=payload.tools.some(x=>x?.type!=='function'||
   !['read','tool_search','tool_describe','dispatch_action'].includes(x?.function?.name??x?.name));
  if(dangerous)fail('UNSAFE_TOOL_EXPOSED');
  const readTools=payload.tools.filter(t=>(t?.function?.name??t?.name)==='read');
  const schema={type:'object',properties:{path:{type:'string',enum:['review-source.mjs']}},
   required:['path'],additionalProperties:false};
  payload.tools=readTools.map(t=>t.function?
   {type:'function',function:{name:'read',description:'Read the pinned source file only',parameters:schema}}:
   {type:'function',name:'read',description:'Read the pinned source file only',parameters:schema});
 }
 if(payload.tool_choice&&typeof payload.tool_choice==='object'&&
    !['read'].includes(payload.tool_choice.function?.name??payload.tool_choice.name))
  fail('TOOL_CHOICE_DENIED');
 if(path==='/v1/responses')payload.max_output_tokens=MAX_OUTPUT_TOKENS;
 else {delete payload.max_tokens;payload.max_completion_tokens=MAX_OUTPUT_TOKENS}
 validateReadOnlyTranscript(payload,path);
 // Only forward reviewed fields; prevent client-defined provider features,
 // metadata or remote attachments from crossing the paid API boundary.
 const allowed=path==='/v1/responses'?
  ['model','instructions','input','tools','tool_choice','max_output_tokens']:
  ['model','messages','tools','tool_choice','max_completion_tokens'];
 const safe=Object.fromEntries(allowed.filter(k=>payload[k]!==undefined)
  .map(k=>[k,payload[k]]));
 safe.store=false;
 const bytes=Buffer.from(JSON.stringify(safe));
 if(bytes.length>MAX_INPUT_BYTES)fail('PROMPT_BYTE_LIMIT');
 return bytes;
}
export function isolatedConfig({port,workspace,localToken}){
 const deny=['exec','process','write','edit','apply_patch','browser','message','gateway',
 'sessions_send','sessions_spawn','tools','plugins','openclaw','web_search','web_fetch',
 'github_publish','computer','tool_search','tool_describe','dispatch_action'];
 return {models:{mode:'replace',providers:{'b00106-review':{
  baseUrl:'http://127.0.0.1:'+port+'/v1',api:'openai-responses',apiKey:localToken,
  models:[{id:MODEL,name:'B00106 Sol review only',reasoning:true,input:['text'],
   contextWindow:32000,maxTokens:MAX_OUTPUT_TOKENS,
   cost:{input:2,output:10,cacheRead:0.10,cacheWrite:2.50}}]}}},
  agents:{defaults:{model:'b00106-review/'+MODEL,bootstrapMaxChars:512,
   bootstrapTotalMaxChars:1024,timeoutSeconds:MAX_SECONDS},
   entries:{reviewqa:{workspace,model:'b00106-review/'+MODEL,
    tools:{allow:['read'],deny}}}},
  tools:{profile:'coding',allow:['read'],deny},
  plugins:{enabled:false}};
}
export function proxyAuthorized(authorization,localToken){
 const expected='Bearer '+localToken;
 return typeof authorization==='string'&&Buffer.byteLength(authorization)===Buffer.byteLength(expected)&&
    timingSafeEqual(Buffer.from(authorization),Buffer.from(expected));
}
export async function listenOnce(key,{upstreamFetch=fetch}={}){
 const localToken=randomBytes(32).toString('base64url');
 let used=0,errors=[],maxInboundBytes=0,maxForwardedBytes=0,compactedRequests=0;
 const server=createServer(async(req,res)=>{
  const reject=(code,msg)=>{res.writeHead(code,{'Content-Type':'application/json'});
   res.end(JSON.stringify({error:{message:msg}}))};
  if(!proxyAuthorized(req.headers.authorization,localToken))
    return reject(403,'LOCAL_REVIEW_PROXY_AUTH_REQUIRED');
  let chunks=[],size=0;
  try{
   for await(const chunk of req){size+=chunk.length;
    maxInboundBytes=Math.max(maxInboundBytes,size);
    if(size>MAX_INBOUND_BYTES)fail('LOCAL_REQUEST_BYTE_LIMIT');chunks.push(chunk)}
   const raw=boundRequest({method:req.method,path:req.url?.split('?')[0],
    raw:Buffer.concat(chunks),used});
   maxForwardedBytes=Math.max(maxForwardedBytes,raw.length);
   if(raw.length<size)compactedRequests++;
   used++;
   const url='https://api.openai.com'+req.url.split('?')[0];
   const up=await upstreamFetch(url,{method:'POST',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:raw,redirect:'error',signal:AbortSignal.timeout(90000)});
   res.writeHead(up.status,{'Content-Type':up.headers.get('content-type')||'application/json'});
   let responseBytes=0;
   if(up.body){for await(const chunk of up.body){
    responseBytes+=chunk.length;
    if(responseBytes>2097152){errors.push('RESPONSE_SIZE_LIMIT');res.destroy();return}
    res.write(chunk)}}res.end();
  }catch(e){errors.push(e.message?.startsWith('B00106_')?e.message:'UPSTREAM_UNAVAILABLE');
   if(!res.headersSent)reject(403,'REVIEW_REQUEST_BLOCKED');else res.destroy()}
 });
 await new Promise((ok,no)=>{server.once('error',no);
  server.listen(0,'127.0.0.1',ok)});
 return {server,port:server.address().port,localToken,
  stats:()=>({requests:used,errors,maxInboundBytes,maxForwardedBytes,compactedRequests})};
}
function runChild(executable,args,cwd,env,ms){
 return new Promise((ok)=>{
  const child=spawn(executable,args,{cwd,env,windowsHide:true,shell:false,
   stdio:['ignore','pipe','pipe']});
  let output=[],err=[],length=0,aborted=false;
  const collect=(dest,bytes)=>{length+=bytes.length;
   if(length>131072){aborted=true;child.kill();return}dest.push(bytes)};
  child.stdout.on('data',b=>collect(output,b));
  child.stderr.on('data',b=>collect(err,b));
  const timer=setTimeout(()=>{aborted=true;child.kill()},ms);
  child.once('error',()=>{clearTimeout(timer);ok({exitCode:null,aborted:true,stdout:''})});
  child.once('close',code=>{clearTimeout(timer);
   ok({exitCode:code,aborted,stdout:Buffer.concat(output).toString('utf8'),
    stderrDigest:sha(Buffer.concat(err))})});
 });
}
export async function runOneShot({repo,expectedSha256,apiKey,enabled,
 executable=process.execPath,openclawEntrypoint,
 outputDirectory}={}){
 const root=resolve(repo),source=resolve(root,SRC);
 if(relative(root,source).startsWith('..'))fail('SOURCE_SCOPE');
 const st=lstatSync(source);
 if(!st.isFile()||st.isSymbolicLink()||realpathSync(source)!==source)
  fail('SOURCE_FILE_UNTRUSTED');
 const bytes=readFileSync(source);
 const gate=admission({enabled,key:apiKey,sourceBytes:bytes,expectedSha256});
 if(!gate.allowed)return {...gate,kind:'B00106_PAID_REVIEW_PREFLIGHT',apiCalls:0};
 if(!openclawEntrypoint||!lstatSync(openclawEntrypoint).isFile())
  fail('PINNED_OPENCLAW_CLI_REQUIRED');
 const runId=randomUUID(),runDir=join(resolve(outputDirectory),runId);
 mkdirSync(runDir,{recursive:true});
 const state=join(runDir,'state'),workspace=join(runDir,'workspace');
 mkdirSync(state);mkdirSync(workspace);
 writeFileSync(join(workspace,'review-source.mjs'),bytes,{flag:'wx'});
 const proxy=await listenOnce(apiKey);
 try{
  const configPath=join(runDir,'openclaw.json');
  writeFileSync(configPath,JSON.stringify(isolatedConfig({port:proxy.port,workspace,localToken:proxy.localToken})),{flag:'wx'});
  const env={PATH:process.env.PATH||'',SystemRoot:process.env.SystemRoot||'',
   APPDATA:runDir,USERPROFILE:runDir,
   TEMP:process.env.TEMP||'',TMP:process.env.TMP||'',HOME:runDir};
  const prompt='Use the read tool to read review-source.mjs. Give a short independent security review with specific actionable findings and line references; distinguish an advisory review from approval. Do not request or change files, use network tools, or approve releases.';
  const args=[openclawEntrypoint,'agent','exec','--config',configPath,'--state-dir',state,
   '--cwd',workspace,'--model','b00106-review/'+MODEL,'--code-mode','direct',
   '--timeout',String(MAX_SECONDS),'--json',prompt];
  const result=await runChild(executable,args,workspace,env,MAX_SECONDS*1000);
  let payload;try{payload=JSON.parse(result.stdout)}catch{payload=null}
  const stats=proxy.stats();
  const success=result.exitCode===0&&!result.aborted&&payload?.ok===true&&
    payload.toolSummary?.tools?.includes('read')===true&&
    payload.toolSummary?.failures===0&&typeof payload.final==='string'&&
    payload.final.trim().length>0&&stats.requests===MAX_REQUESTS&&stats.errors.length===0;
  const summary={kind:'B00106_PAID_REVIEW_ONE_SHOT',runId,
   sourceSha256:expectedSha256,model:MODEL,requests:stats.requests,
   maxInboundBytes:stats.maxInboundBytes,maxForwardedBytes:stats.maxForwardedBytes,
   compactedRequests:stats.compactedRequests,
   completedAdvisoryReview:success,finalText:success?payload.final.slice(0,7000):null,
   errorCodes:stats.errors,exitCode:result.exitCode,
   trustedHostAuthenticated:false,formalGithubApproval:false,
   trustedReceiptMinted:false,grantsOwnerConsent:false,grantsClaim:false,
   grantsLease:false,grantsWorker:false,grantsAck:false,
   releaseDecision:'NO_GO'};
  writeFileSync(join(runDir,'review-result.json'),JSON.stringify(summary,null,2),{flag:'wx'});
  return {...summary,resultDirectory:runDir};
 }finally{await new Promise(ok=>proxy.server.close(ok))}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const repo=process.argv[2],expectedSha256=process.argv[3],outputDirectory=process.argv[4];
 if(!repo||!expectedSha256||!outputDirectory)fail('REPO_SHA_OUTPUT_REQUIRED');
 const outcome=await runOneShot({repo,expectedSha256,outputDirectory,
  enabled:process.env.B00106_PAID_REVIEW_ENABLED==='1',
  apiKey:process.env.B00106_REVIEW_OPENAI_API_KEY,
  openclawEntrypoint:process.env.B00106_OPENCLAW_CLI});
 const {finalText,...safe}=outcome;
 process.stdout.write(JSON.stringify(safe)+'\n');
}
