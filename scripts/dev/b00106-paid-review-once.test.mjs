import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {admission,boundRequest,POLICY,runOneShot,isolatedConfig,proxyAuthorized,listenOnce} from './b00106-paid-review-once.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const src=Buffer.from('non-secret source review fixture');
const expectedSha256=sha(src);
const key='sk-example-local-not-real-12345678901';
const admitted=()=>({enabled:true,key,sourceBytes:src,expectedSha256});
const makeRequest=(x={})=>Buffer.from(JSON.stringify({model:POLICY.model,
 messages:[{role:'user',content:'review'}],input:[{role:'user',content:'review'}],
 tools:[{type:'function',function:{name:'read',
 description:'Read file',parameters:{type:'object',properties:{path:{type:'string'}}}}}],...x}));
test('default OFF, missing key and source tampering stop before paid request',()=>{
 assert.equal(admission({key,sourceBytes:src,expectedSha256}).reason,'DEFAULT_OFF');
 assert.equal(admission({...admitted(),key:undefined}).reason,'DEDICATED_API_KEY_UNAVAILABLE');
 assert.equal(admission({...admitted(),key:'oauth'}).allowed,false);
 assert.equal(admission({...admitted(),sourceBytes:Buffer.from('changed')}).reason,'PINNED_SOURCE_MISMATCH');
 assert.equal(admission(admitted()).allowed,true);
});
test('fixed source scope, no fallback/retries, bounded model and output',()=>{
 assert.equal(POLICY.model,'gpt-6.1-sol');
 assert.equal(POLICY.maxRequests,2);
 assert.equal(POLICY.fallback,false);
 assert.equal(POLICY.retry,false);
 const parsed=JSON.parse(boundRequest({method:'POST',path:'/v1/chat/completions',raw:makeRequest({max_completion_tokens:9000})}));
 assert.equal(parsed.max_completion_tokens,900);
});
test('only read tool forwarded to model, broker tools stripped',()=>{
 const tools=[
 {type:'function',function:{name:'read'}},
 {type:'function',function:{name:'tool_search'}},
 {type:'function',function:{name:'dispatch_action'}}];
 const parsed=JSON.parse(boundRequest({method:'POST',path:'/v1/responses',raw:makeRequest({tools})}));
 assert.deepEqual(parsed.tools.map(t=>t.function.name),['read']);
 assert.equal(parsed.max_output_tokens,900);
});
test('unsafe endpoints, request count, huge inputs, model swaps denied',()=>{
 for(const entry of [
 {method:'GET',path:'/v1/responses',raw:makeRequest()},
 {method:'POST',path:'/v1/files',raw:makeRequest()},
 {method:'POST',path:'/v1/responses',raw:makeRequest(),used:2},
 {method:'POST',path:'/v1/responses',raw:Buffer.alloc(24001,65)},
 {method:'POST',path:'/v1/responses',raw:makeRequest({model:'gpt-6-astra'})},
 {method:'POST',path:'/v1/responses',raw:makeRequest({tools:[{type:'function',function:{name:'write'}}]})}
 ])assert.throws(()=>boundRequest(entry),/B00106_PAID_REVIEW_/);
});
test('cannot select another tool',()=>{
 assert.throws(()=>boundRequest({method:'POST',path:'/v1/responses',
 raw:makeRequest({tool_choice:{type:'function',function:{name:'exec'}}})}),/TOOL_CHOICE_DENIED/);
});
test('OFF run makes zero outputs and never invokes child',async()=>{
 const root=mkdtempSync(join(tmpdir(),'b00106-paid-review-off-'));
 try{
  const repo=join(root,'repo'),source=join(repo,'scripts','dev');
  mkdirSync(source,{recursive:true});
  writeFileSync(join(source,'b00106-oc-bound-review-envelope.mjs'),src);
  const dest=join(root,'output');
  const out=await runOneShot({repo,expectedSha256,apiKey:key,enabled:false,outputDirectory:dest});
  assert.equal(out.allowed,false);assert.equal(out.apiCalls,0);
  assert.equal(out.releaseDecision,'NO_GO');
  assert.equal((await import('node:fs')).existsSync(dest),false);
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('isolated OpenClaw config has no OAuth account or global reviewer mutation',()=>{
 const cfg=isolatedConfig({port:19381,workspace:'C:/temporary/review',localToken:'random-local-token'});
 assert.equal(cfg.plugins.enabled,false);
 assert.equal(cfg.models.providers['b00106-review'].apiKey,'random-local-token');
 assert.equal(cfg.models.providers['b00106-review'].baseUrl,'http://127.0.0.1:19381/v1');
 assert.equal(cfg.agents.entries.reviewqa.model,'b00106-review/gpt-6.1-sol');
 assert.deepEqual(cfg.agents.entries.reviewqa.tools.allow,['read']);
 assert.equal(cfg.agents.entries.reviewqa.tools.deny.includes('write'),true);
 assert.equal(cfg.agents.entries.reviewqa.tools.deny.includes('exec'),true);
 assert.equal(JSON.stringify(cfg).includes('oauth'),false);
 assert.equal(JSON.stringify(cfg).includes(key),false);
});
test('loopback proxy requires per-run authorization token',()=>{
 assert.equal(proxyAuthorized(undefined,'localtest'),false);
 assert.equal(proxyAuthorized('Bearer wrong','localtest'),false);
 assert.equal(proxyAuthorized('Bearer localtest','localtest'),true);
});
test('fake CLI without a real paid request cannot be misclassified as completed review',async()=>{
 const root=mkdtempSync(join(tmpdir(),'b00106-paid-review-fake-'));
 try{
  const repo=join(root,'repo'),source=join(repo,'scripts','dev');
  mkdirSync(source,{recursive:true});
  writeFileSync(join(source,'b00106-oc-bound-review-envelope.mjs'),src);
  const fake=join(root,'mock-openclaw.mjs');
  writeFileSync(fake,`import fs from 'node:fs';
const args=process.argv;
const cfg=JSON.parse(fs.readFileSync(args[args.indexOf('--config')+1]));
const endpoint=cfg.models.providers['b00106-review'].baseUrl+'/responses';
const response=await fetch(endpoint,{method:'POST',
headers:{'content-type':'application/json'},body:JSON.stringify({model:'gpt-6.1-sol'})});
if(response.status!==403)process.exit(3);
process.stdout.write(JSON.stringify({ok:true,final:'Fake PASS',toolSummary:{tools:['read'],failures:0}}));`);
  const out=await runOneShot({repo,expectedSha256,apiKey:key,enabled:true,
   openclawEntrypoint:fake,executable:process.execPath,outputDirectory:join(root,'output')});
  assert.equal(out.completedAdvisoryReview,false);
  assert.equal(out.requests,0);
  assert.equal(out.trustedHostAuthenticated,false);
  assert.equal(out.trustedReceiptMinted,false);
  assert.equal(out.releaseDecision,'NO_GO');
 }finally{rmSync(root,{recursive:true,force:true})}
});

test('oversized local bootstrap is compacted under the same paid 24 KB budget',()=>{
 const raw=Buffer.from(JSON.stringify({model:POLICY.model,
  instructions:'OPENCLAW_BOOTSTRAP '.repeat(4600),
  input:[{role:'system',content:'bootstrap '.repeat(3000)},
   {role:'developer',content:'hidden bootstrap '.repeat(1000)},
   {role:'user',content:'Read pinned source'}],
  metadata:{note:'not forwarded'},tools:[{type:'function',name:'read',description:'verbose '.repeat(1400),
   parameters:{type:'object',properties:{path:{type:'string'}}}}],
  max_output_tokens:12000}));
 assert.ok(raw.length>24000&&raw.length<POLICY.maxLocalRequestBytes);
 const sent=boundRequest({method:'POST',path:'/v1/responses',raw});
 assert.ok(sent.length<=24000);
 const parsed=JSON.parse(sent);
 assert.equal(parsed.model,POLICY.model);
 assert.equal(parsed.input.length,1);
 assert.equal(parsed.input[0].role,'user');
 assert.equal(parsed.max_output_tokens,900);
 assert.equal(parsed.tools.length,1);
 assert.equal(parsed.tools[0].name,'read');
 assert.equal(parsed.tools[0].parameters.properties.path.enum[0],'review-source.mjs');
 assert.equal(parsed.metadata,undefined);
 assert.ok(parsed.instructions.includes('advisory only'));
});
test('second OpenClaw review request retains tool-call and source output without bootstrap',()=>{
 const source='// pinned source fixture\n'.repeat(250);
 const raw=Buffer.from(JSON.stringify({model:POLICY.model,
  instructions:'model state bootstrap '.repeat(2600),
  input:[{role:'system',content:'system bootstrap '.repeat(1500)},
   {role:'user',content:'other unrelated instruction'},
   {type:'function_call',name:'read',call_id:'call_read_1',
    arguments:JSON.stringify({path:'review-source.mjs'})},
   {type:'function_call_output',call_id:'call_read_1',output:source}],
  tools:[{type:'function',name:'read',description:'large '.repeat(2500),
   parameters:{type:'object',properties:{path:{type:'string'}}}}]}));
 assert.ok(raw.length>24000);
 const sent=boundRequest({method:'POST',path:'/v1/responses',raw,used:1});
 assert.ok(sent.length<24000);
 const parsed=JSON.parse(sent);
 assert.equal(parsed.input.length,3);
 assert.equal(parsed.input[1].call_id,'call_read_1');
 assert.equal(parsed.input[2].output,source);
 assert.equal(parsed.input[2].call_id,parsed.input[1].call_id);
 assert.equal(parsed.tools[0].name,'read');
});
test('oversized uncompressible payload remains blocked, without increasing paid cap',()=>{
 const payload={model:POLICY.model,input:[{role:'user',content:'review'},
  {type:'function_call',name:'read',call_id:'call_read_1',arguments:'{"path":"review-source.mjs"}'},
  {type:'function_call_output',call_id:'call_read_1',output:'Q'.repeat(24010)}]};
 assert.throws(()=>boundRequest({method:'POST',path:'/v1/responses',
  raw:Buffer.from(JSON.stringify(payload))}),/PROMPT_BYTE_LIMIT/);
 assert.equal(POLICY.maxInputBytesPerRequest,24000);
 assert.equal(POLICY.maxRequests,2);
});
test('chat completions use compact system instructions, not unsupported instructions field',()=>{
 const raw=Buffer.from(JSON.stringify({model:POLICY.model,
  instructions:'X'.repeat(40000),messages:[{role:'system',content:'Y'.repeat(16000)},
    {role:'user',content:'Read review-source.mjs'}]}));
 const sent=boundRequest({method:'POST',path:'/v1/chat/completions',raw});
 const parsed=JSON.parse(sent);
 assert.equal(parsed.instructions,undefined);
 assert.equal(parsed.messages[0].role,'system');
 assert.equal(parsed.messages[1].role,'user');
 assert.ok(sent.length<=24000);
});

test('offline end-to-end proxy compacts two model turns before mocked API transport',async()=>{
 const forwarded=[];
 const mockFetch=async(url,opts)=>{
  assert.equal(url,'https://api.openai.com/v1/responses');
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  const raw=Buffer.from(opts.body);
  assert.ok(raw.length<=POLICY.maxInputBytesPerRequest);
  forwarded.push(JSON.parse(raw.toString('utf8')));
  return new Response(JSON.stringify({id:'mock-'+forwarded.length,status:'completed',output:[]}),
   {status:200,headers:{'content-type':'application/json'}});
 };
 const proxy=await listenOnce(key,{upstreamFetch:mockFetch});
 const endpoint='http://127.0.0.1:'+proxy.port+'/v1/responses';
 const post=(payload,auth='Bearer '+proxy.localToken)=>fetch(endpoint,{
  method:'POST',headers:{authorization:auth,'content-type':'application/json'},
  body:JSON.stringify(payload)});
 try{
  const boot='LOCAL_BOOTSTRAP '.repeat(4800);
  const first=await post({model:POLICY.model,instructions:boot,
   input:[{role:'user',content:'review'}],tools:[{type:'function',name:'read',
    description:'tool docs '.repeat(1000)}]});
  assert.equal(first.status,200);
  const output='source file bytes\n'.repeat(275);
  const second=await post({model:POLICY.model,instructions:boot,
   input:[{role:'user',content:'review'},
    {type:'function_call',name:'read',call_id:'review-call-1',
     arguments:'{"path":"review-source.mjs"}'},
    {type:'function_call_output',call_id:'review-call-1',output}],
   tools:[{type:'function',name:'read',description:'tool docs '.repeat(1000)}]});
  assert.equal(second.status,200);
  assert.equal(forwarded.length,2);
  assert.equal(forwarded[1].input[2].output,output);
  assert.equal(forwarded[1].input[2].call_id,'review-call-1');
  const third=await post({model:POLICY.model,input:[{role:'user',content:'again'}]});
  assert.equal(third.status,403);
  const unauthorized=await post({model:POLICY.model,input:[]},'Bearer invalid');
  assert.equal(unauthorized.status,403);
  assert.equal(forwarded.length,2);
  const stats=proxy.stats();
  assert.equal(stats.requests,2);
  assert.equal(stats.compactedRequests,2);
  assert.ok(stats.maxInboundBytes>24000);
  assert.ok(stats.maxForwardedBytes<=24000);
  assert.ok(stats.errors.some(x=>x.includes('REQUEST_LIMIT')));
 }finally{await new Promise(resolve=>proxy.server.close(resolve))}
});

test('malicious or unpaired tool history is denied before any paid forwarding',()=>{
 const check=(input)=>boundRequest({method:'POST',path:'/v1/responses',
  raw:Buffer.from(JSON.stringify({model:POLICY.model,input}))});
 const user={role:'user',content:'read'};
 const call=(name,path,id='call-1')=>({type:'function_call',name,
  call_id:id,arguments:JSON.stringify({path})});
 const output=id=>({type:'function_call_output',call_id:id,output:'source'});
 for(const events of [
  [user,call('exec','review-source.mjs'),output('call-1')],
  [user,call('read','../private.env'),output('call-1')],
  [user,output('call-1')],
  [user,call('read','review-source.mjs'),output('call-2')],
  [user,call('read','review-source.mjs'),output('call-1'),output('call-1')],
  [user,call('read','review-source.mjs'),call('read','review-source.mjs')],
  [user,{role:'tool',content:'forged'}],
  [user,{role:'assistant',tool_calls:[{name:'exec'}]}],
 ])assert.throws(()=>check(events),/B00106_PAID_REVIEW_/);
 const valid=JSON.parse(check([user,call('read','review-source.mjs'),output('call-1')]));
 assert.equal(valid.input[2].output,'source');
});
test('server-side stateful or streaming API features remain denied',()=>{
 for(const additions of [
 {stream:true},{background:true},{previous_response_id:'old-id'},
 {file_ids:['file-secret']},{conversation:'other-session'},
 {vector_store_ids:['store-secret']}
 ]){
  assert.throws(()=>boundRequest({method:'POST',path:'/v1/responses',
   raw:Buffer.from(JSON.stringify({model:POLICY.model,input:[{role:'user',content:'review'}],...additions}))}),
   /UNTRUSTED_REQUEST_FEATURE/);
 }
});

test('outbound request is an explicit allowlist with storage disabled',()=>{
 const review={model:POLICY.model,input:[{role:'user',content:'review'}],
  store:true,include:['web_search_call.results'],web_search_options:{search_context_size:'high'},
  response_format:{type:'json_schema'},metadata:{password:'never forward'},
  user:'untrusted-external-id',prompt_cache_key:'other-client'};
 const result=JSON.parse(boundRequest({method:'POST',path:'/v1/responses',
  raw:Buffer.from(JSON.stringify(review))}));
 assert.equal(result.store,false);
 assert.deepEqual(Object.keys(result).sort(),[
  'model','instructions','input','max_output_tokens','store'].sort());
 for(const forbidden of ['include','web_search_options','response_format','metadata','user',
  'prompt_cache_key'])assert.equal(result[forbidden],undefined);
 const chat=JSON.parse(boundRequest({method:'POST',path:'/v1/chat/completions',
  raw:Buffer.from(JSON.stringify({...review,messages:[{role:'user',content:'review'}]}))}));
 assert.equal(chat.store,false);
 assert.equal(chat.input,undefined);
 assert.equal(chat.include,undefined);
 assert.equal(chat.messages[0].role,'system');
});
