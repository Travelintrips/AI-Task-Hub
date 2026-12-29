// Disposable PostgreSQL 17 integration runner for the B001-06 replacement observer.
// Creates and destroys one exact loopback-only database. Never connects to CST-DEV.
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';

const dsn=process.env.B00106_SUCCESSOR_TEST_DSN;
if(typeof dsn!=='string')throw Error('B00106_SUCCESSOR_PG17_DSN_REQUIRED');
const url=new URL(dsn);
if(!['postgres:','postgresql:'].includes(url.protocol)||url.hostname!=='127.0.0.1'||
 url.port!=='5432'||decodeURIComponent(url.username)!=='postgres'||url.search||url.hash||
 url.pathname!=='/b00106_successor_registry_qa'||!url.password)
 throw Error('B00106_SUCCESSOR_PG17_EXACT_LOOPBACK_DSN_REQUIRED');

const requireApi=createRequire(new URL('../../artifacts/api-server/package.json',import.meta.url));
const {Client}=requireApi('pg');
const maintenance=new URL(dsn);
maintenance.pathname='/postgres';
const admin=new Client({connectionString:maintenance.toString(),connectionTimeoutMillis:5000,query_timeout:15000});
let created=false;
let exitCode=1;
try{
 await admin.connect();
 const admission=await admin.query("SELECT current_database() AS db,inet_server_addr()::text AS server_addr,current_user AS actor,session_user AS login");
 if(admission.rows[0].db!=='postgres'||admission.rows[0].actor!=='postgres'||
  admission.rows[0].login!=='postgres'||!admission.rows[0].server_addr)
  throw Error('B00106_SUCCESSOR_PG17_DISPOSABLE_ADMIN_ADMISSION_DENIED');
 // The client DSN above is pinned to loopback. In GitHub Actions, that
 // loopback is forwarded to the PostgreSQL service container, whose own
 // inet_server_addr() is a container address rather than 127.0.0.1.
 const existing=await admin.query("SELECT 1 FROM pg_database WHERE datname='b00106_successor_registry_qa'");
 if(existing.rowCount)throw Error('B00106_SUCCESSOR_PG17_DATABASE_ALREADY_EXISTS');
 await admin.query('CREATE DATABASE b00106_successor_registry_qa');
 created=true;
 await admin.query("ALTER DATABASE b00106_successor_registry_qa SET cst.b00106_successor_fixture='DISPOSABLE_REGISTRY_ONLY'");
 const child=spawnSync(process.execPath,['--test','scripts/dev/b00106-successor-registry-pg.qa.mjs'],{
  cwd:process.cwd(),
  env:{...process.env,NODE_ENV:'test',B00106_SUCCESSOR_DISPOSABLE_REGISTRY:'true'},
  encoding:'utf8',timeout:240000,windowsHide:true,maxBuffer:16*1024*1024
 });
 if(child.stdout)process.stdout.write(child.stdout);
 if(child.stderr)process.stderr.write(child.stderr);
 if(child.error)throw child.error;
 if(child.signal)throw Error('B00106_SUCCESSOR_PG17_TEST_SIGNAL_'+child.signal);
 exitCode=child.status??1;
}finally{
 if(admin._connected){
  if(created){
   await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='b00106_successor_registry_qa' AND pid<>pg_backend_pid()");
   await admin.query('DROP DATABASE IF EXISTS b00106_successor_registry_qa WITH (FORCE)');
  }
  await admin.end();
 }
}
if(exitCode!==0)process.exitCode=exitCode;
else console.log('B00106_SUCCESSOR_PG17_DISPOSABLE_INTEGRATION_PASS; fixture database dropped; no live database touched');
