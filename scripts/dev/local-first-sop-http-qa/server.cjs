const https=require('node:https'),fs=require('node:fs'),crypto=require('node:crypto');
const {Pool}=require('/app/artifacts/api-server/node_modules/pg');
const e=process.env;
if(e.CST_SOP_HTTP_QA!=='1'||e.APP_ENV!=='development'||!e.QA_TOKEN||e.QA_TOKEN.length<64||
   e.QA_DB_HOST!=='qa-db'||e.QA_DB_USER!=='qa_gateway_login'||!e.QA_DB_PASSWORD)throw Error('QA_CONFIG_DENIED');
const pool=new Pool({host:e.QA_DB_HOST,user:e.QA_DB_USER,password:e.QA_DB_PASSWORD,database:'postgres',max:1,connectionTimeoutMillis:3000,statement_timeout:3500});
const expected={jobId:'a1000000-0000-4000-8000-000000000001',commandId:'a1000000-0000-4000-8000-000000000002',eventId:'qa-role-http-boundary'};
function eq(a,b){const x=Buffer.from(a||''),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y)}
function send(res,status,body){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body))}
const srv=https.createServer({key:fs.readFileSync('/qa/server.key'),cert:fs.readFileSync('/qa/server.crt'),minVersion:'TLSv1.2'},async(req,res)=>{
 try {
 if(req.method!=='POST'||req.url!=='/qa/sop-read/release')return send(res,404,{error:'NOT_FOUND'});
 if(!eq(req.headers.authorization,'Bearer '+e.QA_TOKEN))return send(res,401,{error:'AUTH_REQUIRED'});
 if(req.headers['content-type']!=='application/json')return send(res,415,{error:'CONTENT_TYPE'});
 let s='';for await(const chunk of req){s+=chunk;if(Buffer.byteLength(s)>2048)return send(res,413,{error:'BODY_LIMIT'})}
 let b;try{b=JSON.parse(s)}catch{return send(res,400,{error:'BODY_INVALID'})}
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).sort().join(',')!=='commandId,eventId,jobId')return send(res,400,{error:'FIELDS_DENIED'});
 if(Object.keys(expected).some(k=>b[k]!==expected[k]))return send(res,403,{error:'ASSIGNMENT_DENIED'});
 const q=await pool.query('SELECT sop_entry_qa.authority_release($1::uuid,$2::uuid,$3::text) AS result',[b.jobId,b.commandId,b.eventId]);
 const x=q.rows[0]?.result;
 if(x?.released!==true)return send(res,409,{released:false,reason:x?.reason||'DENIED'});
 if(x.instruction!=='QA_NOOP_READ_ONLY'||x.eventId!==b.eventId)return send(res,503,{error:'RESULT_INVALID'});
 send(res,200,{released:true,instruction:x.instruction,eventId:x.eventId});
 } catch {if(!res.headersSent)send(res,503,{error:'AUTHORITY_UNAVAILABLE'});else res.end()}
});
srv.requestTimeout=5000;srv.headersTimeout=5000;srv.listen(8443,'0.0.0.0',()=>console.log('QA_TLS_GATEWAY_READY'));
