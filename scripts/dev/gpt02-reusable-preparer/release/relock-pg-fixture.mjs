// Test-only bridge. It may only operate on the uniquely named disposable
// network-none test container and the isolated database. No live DB access.
import {spawnSync} from 'node:child_process';
import {runDedicatedRelock} from './relock-only.mjs';
const container=process.argv[2];
if(!/^gpt02-release-relock-[a-f0-9]{12}$/.test(container??''))throw Error('FIXTURE_CONTAINER_REQUIRED');
const seen=[];
const client={query:async ({text})=>{
 seen.push(text);
 // The production query must still pin database postgres. Only the fixture
 // substitutes the exact database-name anchor; all catalog/role/body checks
 // and the relock call execute unmodified inside the disposable PG instance.
 const anchor="current_database()='postgres'";
 if(text.includes(anchor)){
  if(text.split(anchor).length!==2)throw Error('FIXTURE_ANCHOR_INVALID');
  text=text.replace(anchor,"current_database()='gpt02_core_preparation_isolated'");
 }
 const sql='SELECT row_to_json(x) FROM ('+text+') x;';
 const p=spawnSync('docker',['exec','-i',container,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','dev_gpt02_relock_catalog_auditor','-d','gpt02_core_preparation_isolated'],{input:sql,encoding:'utf8',timeout:20000});
 if(p.status!==0)throw Error('FIXTURE_SQL_FAILED: '+p.stderr);
 return {rows:p.stdout.trim().split('\n').filter(Boolean).map(JSON.parse)};
}};
try{const r=await runDedicatedRelock(client);console.log(JSON.stringify({evidence:r,queryCount:seen.length}));}
catch(e){console.log(JSON.stringify({error:e.message,queryCount:seen.length}));process.exitCode=3;}
