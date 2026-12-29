import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash,X509Certificate} from "node:crypto";
import {canonicalDevPoolTls} from "../../lib/db/src/canonical-dev-pool-tls.ts";
import {renderAuthRoutes,routes,BEFORE,AFTER} from "./job04-auth-nginx-cutover.mjs";
const h=x=>createHash("sha256").update(x).digest("hex");
const env={NODE_ENV:"development",APP_ENV:"development",PUBLIC_APP_BASE_URL:"https://dev-ai-task.cstlogistic.co.id",SUPABASE_URL_DEV:"https://xssrfshdrtdfupgqwfdw.supabase.co"};
const dsn="postgresql://postgres.xssrfshdrtdfupgqwfdw:fixture@aws-1-ap-southeast-2.pooler.supabase.com:5432/postgres";
test("canonical real DEV uses pinned CA and verified TLS; PROD/synthetic unchanged",()=>{
 const tls=canonicalDevPoolTls(env,dsn);
 assert.equal(tls.rejectUnauthorized,true);
 assert.equal(new X509Certificate(tls.ca).fingerprint256,"80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA");
 assert.equal(canonicalDevPoolTls({...env,NODE_ENV:"production"},dsn),undefined);
 assert.equal(canonicalDevPoolTls({...env,SUPABASE_URL_DEV:"https://synthetic.invalid"},dsn),undefined);
});
test("strict real DEV rejects TLS override or wrong target without leaking DSN",()=>{
 for(const bad of [dsn+"?sslmode=disable",dsn+"?sslmode=require",dsn.replace("postgres.xssrf","postgres.wrong"),dsn.replace("aws-1-ap-southeast-2","aws-0-us-east-1"),dsn.replace(":5432",":6543"),"bad",dsn+"#x"])
  assert.throws(()=>canonicalDevPoolTls(env,bad),/CST_DEV_DB_TLS_/);
 assert.throws(()=>canonicalDevPoolTls({...env,DB_SSL:"false"},dsn),/CST_DEV_DB_TLS_PIN_REQUIRED/);
});
const start="server {\n    server_name dev-ai-task.cstlogistic.co.id;\n";
const old="proxy_pass http://127.0.0.1:18499;",newPort="proxy_pass http://127.0.0.1:18181;";
const block=(r,method)=>"    location = "+r+" {\n        limit_except "+method+" { deny all; }\n        "+old+"\n        proxy_set_header Authorization $http_authorization;\n        add_header Cache-Control \"no-store\" always;\n    }\n";
const other="    location = /unchanged {\n        "+old+"\n    }\n}\n";
const fixture=start+routes.map((r,i)=>block(r,i===0?"POST":"GET")).join("")+other;
const expected=start+routes.map((r,i)=>block(r,i===0?"POST":"GET").replace(old,newPort)).join("")+other;
test("only three exact upstreams change; all headers, limits and other locations retained",()=>{
 assert.equal(renderAuthRoutes(fixture,h(fixture),h(expected)),expected);
 assert.match(BEFORE,/^[a-f0-9]{64}$/); assert.match(AFTER,/^[a-f0-9]{64}$/); assert.notEqual(BEFORE,AFTER);
});
test("renderer fails closed for unknown full input/output, foreign host or missing/duplicate location",()=>{
 assert.throws(()=>renderAuthRoutes(fixture),/BASELINE_DRIFT/);
 assert.throws(()=>renderAuthRoutes(fixture,h(fixture),h(fixture)),/OUTPUT_DRIFT/);
 for(const bad of [fixture.replace("dev-ai-task.","ai-task."),fixture.replace(routes[0],"/missing"),fixture+block(routes[0],"POST"),fixture.replace(old,newPort)])
  assert.throws(()=>renderAuthRoutes(bad,h(bad),h(expected)),/DEV_AUTH_ROUTE_/);
});
