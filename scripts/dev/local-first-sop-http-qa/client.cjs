const https=require('node:https'),fs=require('node:fs'),assert=require('node:assert/strict');
const b={jobId:'a1000000-0000-4000-8000-000000000001',commandId:'a1000000-0000-4000-8000-000000000002',eventId:'qa-role-http-boundary'};
const token=process.env.QA_TOKEN,ca=fs.readFileSync('/qa/server.crt');
function request(body,credential=token){return new Promise((resolve,reject)=>{
 const p=JSON.stringify(body);const req=https.request({hostname:'qa-hub',port:8443,path:'/qa/sop-read/release',method:'POST',ca,rejectUnauthorized:true,timeout:5000,headers:{'content-type':'application/json','content-length':Buffer.byteLength(p),...(credential?{authorization:'Bearer '+credential}:{})}},res=>{let s='';res.on('data',c=>s+=c);res.on('end',()=>{try{resolve([res.statusCode,JSON.parse(s)])}catch(e){reject(e)}})});
 req.on('error',reject);req.on('timeout',()=>req.destroy(Error('timeout')));req.end(p);
})}
async function run(){
 const check=async(name,body,cred,code)=>{const [status,x]=await request(body,cred);assert.equal(status,code);assert.equal('instruction' in x,code===200);if(code===200){assert.equal(x.instruction,'QA_NOOP_READ_ONLY');assert.equal(x.eventId,b.eventId)}console.log('PASS '+name)};
 if(process.argv[2]==='before'){
 await check('missing_token',b,'',401);await check('invalid_token',b,'wrong',401);
 await check('wrong_assignment',{...b,commandId:b.jobId},token,403);
 await check('caller_fingerprint_denied',{...b,fingerprint:'forged'},token,400);
 await check('no_ack_real_login',b,token,409);
 }else if(process.argv[2]==='after'){
 await check('strict_tls_authenticated_release',b,token,200);
 await check('replay_no_instruction',b,token,409);
 }else throw Error('mode');
}
run().catch(e=>{console.error(e.name,e.message);process.exitCode=1});
