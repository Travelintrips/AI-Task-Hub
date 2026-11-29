import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const port = randomInt(22000, 29000);
const appPath = fileURLToPath(new URL('../dist/index.mjs', import.meta.url));
const child=spawn(process.execPath,[appPath],{env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test',APP_ENV:'test',SESSION_SECRET:'synthetic-batch001-http-test-only-2026-credential',DISABLE_BACKGROUND_SCHEDULERS:'true',SUPABASE_DATABASE_URL_DEV:'postgres://synthetic:synthetic@127.0.0.1:1/synthetic',PORT:String(port),HOST:'127.0.0.1'},stdio:['ignore','ignore','pipe']});
let diagnostic='';child.stderr.on('data',b=>{diagnostic+=b.toString().slice(0,2000)});
try {
 let ready=false;
 for(let i=0;i<50;i++){
  if(child.exitCode!==null) throw Error(`server exited ${child.exitCode}: ${diagnostic.slice(-500).replace(/synthetic-batch001-http-test-only-2026-credential/g,"[redacted]")}`);
  try {const r=await fetch(`http://127.0.0.1:${port}/api/autonomous-batches`); if(r.status===401){ready=true;break;} throw Error(`unexpected HTTP ${r.status}`);}catch(e){if(String(e).includes('unexpected'))throw e;await delay(200);}
 }
 assert.ok(ready,'isolated server did not become ready');
 for(const [method,path] of [['GET','/api/autonomous-batches'],['POST','/api/autonomous-batches'],['GET','/api/autonomous-batches/00000000-0000-4000-8000-000000000000'],['PATCH','/api/autonomous-batches/00000000-0000-4000-8000-000000000000/jobs/J01']]){
  const r=await fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{'Content-Type':'application/json'},...(method==='GET'?{}:{body:'{}'})});
  assert.equal(r.status,401,`${method} ${path} must reject anonymous`);
 }
 console.log('HTTP_AUTH_NEGATIVE_4_OF_4_PASS');
} finally {child.kill('SIGTERM');await delay(300);if(child.exitCode===null)child.kill('SIGKILL');}
