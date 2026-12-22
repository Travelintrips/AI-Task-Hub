#!/bin/bash
set -euo pipefail
umask 077
n=cst-sop-http-qa-$(openssl rand -hex 6)
tmp=$(mktemp -d /tmp/cst-sop-http-qa.XXXXXXXX)
db=$n-db; hub=$n-hub; net=$n-net
cleanup(){ docker rm -f "$hub" "$db" >/dev/null 2>&1 || true; docker network rm "$net" >/dev/null 2>&1 || true; rm -rf -- "$tmp"; }
trap cleanup EXIT
mkdir "$tmp/hub" "$tmp/client"
cat > "$tmp/hub/server.cjs" <<'QA_FILE'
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
QA_FILE
cat > "$tmp/client/client.cjs" <<'QA_FILE'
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
QA_FILE
cat > "$tmp/setup.sql" <<'QA_SQL'
CREATE ROLE anon; CREATE ROLE authenticated;
-- AI Task is the authoritative job ledger; no access through Supabase Data API.
-- Additive migration only: existing operational tasks and audit logs remain untouched.
CREATE SCHEMA IF NOT EXISTS ai_task_bridge;
REVOKE ALL ON SCHEMA ai_task_bridge FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS ai_task_bridge.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL CHECK (source IN ('AI_CORE', 'CHATGPT', 'OPENCLAW', 'WHATSAPP', 'WORKER')),
  external_id text NOT NULL,
  idempotency_key text NOT NULL,
  source_session_id text,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'QUEUED'
    CHECK (status IN ('QUEUED', 'WAITING_FOR_WORKER', 'RUNNING', 'SUSPECTED_STALL', 'BLOCKED', 'FAILED', 'WAITING_FOR_ACK', 'COMPLETED')),
  owner text,
  lease_token uuid,
  lease_until timestamptz,
  callback_id text,
  callback_received_at timestamptz,
  result_verified_at timestamptz,
  result_summary text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, idempotency_key)
);

CREATE TABLE IF NOT EXISTS ai_task_bridge.job_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id) ON DELETE RESTRICT,
  event_id text NOT NULL UNIQUE,
  kind text NOT NULL,
  sender text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_task_bridge.sessions (
  source text NOT NULL,
  session_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('IDLE', 'RUNNING', 'SUSPECTED_STALL', 'DISCONNECTED', 'AUTH_REQUIRED')),
  owner text,
  job_id uuid REFERENCES ai_task_bridge.jobs(id) ON DELETE SET NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, session_id)
);

CREATE INDEX IF NOT EXISTS bridge_jobs_status_idx ON ai_task_bridge.jobs (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS bridge_jobs_session_idx ON ai_task_bridge.jobs (source, source_session_id);
CREATE INDEX IF NOT EXISTS bridge_events_job_idx ON ai_task_bridge.job_events (job_id, received_at DESC);
CREATE INDEX IF NOT EXISTS bridge_sessions_seen_idx ON ai_task_bridge.sessions (last_seen_at DESC);

ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.job_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.sessions ENABLE ROW LEVEL SECURITY;
-- No RLS policies or GRANTs are created: only the backend privileged DB
-- connection is allowed to access this non-exposed schema.


-- ISOLATED QA ONLY. Not a migration or active runtime authorization.
-- Run after the exact existing AI Task bridge registry schema in disposable PG17.
-- Trusted supervisor supplies expected binding from authoritative context, never a worker request.
CREATE SCHEMA sop_entry_qa;
CREATE FUNCTION sop_entry_qa.record_entry(p_job uuid, p_expected jsonb, p_fingerprint text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE j ai_task_bridge.jobs%ROWTYPE; a ai_task_bridge.job_events%ROWTYPE;
  r ai_task_bridge.job_events%ROWTYPE; k ai_task_bridge.job_events%ROWTYPE;
  eid text; inserted uuid; expected_receipt jsonb;
BEGIN
  IF p_expected IS NULL OR jsonb_typeof(p_expected) <> 'object' OR
     p_expected->>'environment' IS DISTINCT FROM 'CST-DEV' OR
     p_expected->>'policyVersion' IS DISTINCT FROM '1.2.2' OR
     p_expected->>'policyCommit' IS DISTINCT FROM 'ba367396384838cf99d226d2b68236f690011170' OR
     p_expected->>'scope' IS DISTINCT FROM 'SOP_READ_JOB_START_QA' OR
     COALESCE(p_expected->>'phase','') NOT IN ('start','resume','handoff') OR
     COALESCE(p_expected->>'jobId','') <> p_job::text OR
     COALESCE(p_expected->>'eventId','') !~ '^qa-[a-zA-Z0-9._-]{1,80}$' OR
     COALESCE(p_expected->>'baseSha','') !~ '^[a-f0-9]{40}$' OR
     COALESCE(p_expected->>'projectGuidanceBlob','') !~ '^[a-f0-9]{40}$' OR
     COALESCE(p_expected->>'checkpointRef','') = '' OR
     COALESCE(p_expected->>'executorId','') = '' OR
     p_expected ? 'fingerprint' OR COALESCE(p_fingerprint,'') !~ '^[a-f0-9]{64}$' THEN
    RETURN 'SOP_ENTRY_SCOPE_DENIED';
  END IF;
  eid:=p_expected->>'eventId';
  -- Row lock serializes entry evidence with a lease replacement using the existing job row.
  SELECT * INTO j FROM ai_task_bridge.jobs WHERE id=p_job FOR UPDATE;
  IF NOT FOUND OR j.external_id IS DISTINCT FROM 'sop-job-entry-qa:'||p_job::text OR
     j.idempotency_key IS DISTINCT FROM 'sop-job-entry-qa:'||p_job::text OR j.source<>'AI_CORE' OR
     j.status<>'RUNNING' OR j.owner IS DISTINCT FROM p_expected->>'executorId' OR
     j.lease_token IS NULL OR j.lease_token::text IS DISTINCT FROM p_expected->>'leaseToken' OR
     j.lease_until IS NULL OR j.lease_until<=clock_timestamp() THEN
    RETURN 'SOP_ENTRY_JOB_OR_LEASE_DENIED';
  END IF;
  -- Read after locking; never trust generic worker claims or receipt declarations.
  SELECT * INTO a FROM ai_task_bridge.job_events WHERE job_id=p_job AND event_id='sop-read-assignment:'||eid
    AND kind='SOP_READ_QA_ASSIGNMENT' AND sender='sop-qa-authority';
  SELECT * INTO r FROM ai_task_bridge.job_events WHERE job_id=p_job AND event_id='sop-read-verified:'||eid
    AND kind='SOP_READ_QA_VERIFIED' AND sender='sop-qa-authority';
  SELECT * INTO k FROM ai_task_bridge.job_events WHERE job_id=p_job AND event_id='sop-read-ack:'||eid
    AND kind='SOP_READ_QA_INDEPENDENT_ACK' AND sender='sop-qa-independent-receiver';
  expected_receipt:=p_expected||jsonb_build_object('fingerprint',p_fingerprint);
  IF a.id IS NULL OR r.id IS NULL OR k.id IS NULL OR a.payload IS DISTINCT FROM p_expected OR
     r.payload IS DISTINCT FROM expected_receipt OR k.payload IS DISTINCT FROM expected_receipt OR
     NOT (a.received_at<=r.received_at AND r.received_at<=k.received_at AND k.received_at<=clock_timestamp()) OR
     j.lease_until<=clock_timestamp() THEN RETURN 'SOP_ENTRY_RECEIPT_DENIED'; END IF;
  -- Record evidence, not authorization. Production must execute its existing
  -- authorized start transition under the same transaction/lock; this QA
  -- function has no execution callback, grant issuance or business status write.
  INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
    VALUES(p_job,'sop-read-entry:'||eid,'SOP_READ_QA_ENTRY_VERIFIED','sop-qa-entry-gate',expected_receipt)
    ON CONFLICT(event_id) DO NOTHING RETURNING id INTO inserted;
  IF inserted IS NULL THEN RETURN 'SOP_ENTRY_ALREADY_CONSUMED_OR_COLLISION'; END IF;
  RETURN 'SOP_ENTRY_LEDGER_MATCH_NOT_EXECUTION_AUTHORITY';
END $$;
REVOKE ALL ON FUNCTION sop_entry_qa.record_entry(uuid,jsonb,text) FROM PUBLIC;

-- Disposable fixture: only the referenced task PK is stubbed; command DDL is copied from the pinned Core schema service.
CREATE SCHEMA ai_platform;
CREATE TABLE ai_platform.ai_coding_tasks(id uuid PRIMARY KEY);
CREATE TABLE IF NOT EXISTS ai_platform.ai_coding_bridge_commands (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      task_id UUID REFERENCES ai_platform.ai_coding_tasks(id) ON DELETE SET NULL,
      external_command_id TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'chatgpt',
      command_type TEXT NOT NULL DEFAULT 'INSTRUCTION',
      instruction TEXT NOT NULL,
      authority_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'RECEIVED',
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT ai_coding_bridge_commands_status_check
        CHECK (status IN ('RECEIVED','PROCESSING','COMPLETED','FAILED','CANCELLED'))
    );


-- Isolated synthetic QA transaction only; never install in shared runtime.
-- Existing authorization/claim and independent native receipt are separate facts.
CREATE FUNCTION sop_entry_qa.release_core_command(p_job uuid,p_command uuid,p_expected jsonb,p_fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE j ai_task_bridge.jobs%ROWTYPE; c ai_platform.ai_coding_bridge_commands%ROWTYPE;
  checked text; expiry timestamptz; release_marker jsonb; n int;
BEGIN
  IF p_expected IS NULL OR p_expected->>'scope' IS DISTINCT FROM 'SOP_READ_JOB_START_QA' OR
     p_expected->>'coreCommandId' IS DISTINCT FROM p_command::text OR
     p_expected->>'jobId' IS DISTINCT FROM p_job::text THEN
     RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_SCOPE_DENIED'); END IF;
  -- All participants must use consistent lock order: Hub job, then Core command.
  SELECT * INTO j FROM ai_task_bridge.jobs WHERE id=p_job FOR UPDATE;
  IF NOT FOUND OR j.external_id IS DISTINCT FROM 'sop-job-entry-qa:'||p_job::text OR
     j.status<>'RUNNING' OR j.lease_until IS NULL OR j.lease_until<=clock_timestamp() OR
     j.lease_token IS NULL OR j.lease_token::text IS DISTINCT FROM p_expected->>'leaseToken' THEN
     RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_HUB_LEASE_DENIED'); END IF;
  SELECT * INTO c FROM ai_platform.ai_coding_bridge_commands WHERE id=p_command FOR UPDATE;
  IF NOT FOUND OR c.external_command_id IS DISTINCT FROM 'sop-command-entry-qa:'||p_command::text OR
     c.source<>'chatgpt' OR c.command_type<>'INSTRUCTION' OR c.status<>'PROCESSING' OR
     c.instruction<>'QA_NOOP_READ_ONLY' OR
     c.authority_json IS DISTINCT FROM '{"approvedActions":["read"],"scope":"SOP_READ_COMMAND_RELEASE_QA_ONLY"}'::jsonb OR
     c.metadata_json->>'qaHubJobId' IS DISTINCT FROM p_job::text OR
     c.metadata_json->>'assignedClientId' IS DISTINCT FROM p_expected->>'executorId' OR
     c.metadata_json->>'claimedBy' IS DISTINCT FROM p_expected->>'executorId' OR
     c.metadata_json->>'claimToken' IS DISTINCT FROM p_expected->>'coreClaimToken' OR
     COALESCE(p_expected->>'coreClaimToken','') !~ '^[a-f0-9-]{36}$' THEN
     RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_CLAIM_OR_AUTHORITY_DENIED'); END IF;
  BEGIN expiry:=(c.metadata_json->>'claimLeaseExpiresAt')::timestamptz;
  EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
    RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_CLAIM_EXPIRY_DENIED'); END;
  IF expiry IS NULL OR NOT isfinite(expiry) OR expiry<=clock_timestamp() THEN
     RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_CLAIM_EXPIRY_DENIED'); END IF;
  -- No second release, even with another event ID on the same Core claim.
  IF c.metadata_json #>> '{sopReadReleaseQa,coreClaimToken}' = p_expected->>'coreClaimToken' THEN
     RETURN jsonb_build_object('released',false,'reason','CORE_RELEASE_ALREADY_CONSUMED'); END IF;
  checked:=sop_entry_qa.record_entry(p_job,p_expected,p_fingerprint);
  IF checked<>'SOP_ENTRY_LEDGER_MATCH_NOT_EXECUTION_AUTHORITY' THEN
     RETURN jsonb_build_object('released',false,'reason',checked); END IF;
  -- A failing postcheck must abort the transaction, rolling back entry evidence.
  IF expiry<=clock_timestamp() OR j.lease_until<=clock_timestamp() THEN
     RAISE EXCEPTION 'CORE_RELEASE_LEASE_EXPIRED_ROLLBACK'; END IF;
  release_marker:=jsonb_build_object('eventId',p_expected->>'eventId','policyCommit',p_expected->>'policyCommit',
    'coreClaimToken',p_expected->>'coreClaimToken','hubLeaseToken',p_expected->>'leaseToken',
    'fingerprint',p_fingerprint,'phase',p_expected->>'phase');
  UPDATE ai_platform.ai_coding_bridge_commands SET metadata_json=metadata_json||jsonb_build_object('sopReadReleaseQa',release_marker)
    WHERE id=p_command AND status='PROCESSING' AND metadata_json->>'claimToken'=p_expected->>'coreClaimToken';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'CORE_RELEASE_WRITE_ROLLBACK'; END IF;
  -- ONLY a fixed synthetic read-only no-op payload may leave this fixture.
  -- No actual command dispatch, no model call, no authority change.
  RETURN jsonb_build_object('released',true,'instruction',c.instruction,'eventId',p_expected->>'eventId');
END $$;
REVOKE ALL ON FUNCTION sop_entry_qa.release_core_command(uuid,uuid,jsonb,text) FROM PUBLIC;

-- Disposable role-bound Hub authority. No active role, route or migration.
CREATE ROLE sop_qa_gate_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_gateway NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_assigner NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_verifier NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE sop_qa_receiver NOLOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA ai_task_bridge TO sop_qa_gate_owner,sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
GRANT USAGE ON SCHEMA ai_platform TO sop_qa_gate_owner;
GRANT USAGE ON SCHEMA sop_entry_qa TO sop_qa_gate_owner,sop_qa_gateway;
GRANT SELECT, UPDATE(lease_until) ON ai_task_bridge.jobs TO sop_qa_gate_owner;
GRANT SELECT, INSERT(job_id,event_id,kind,sender,payload) ON ai_task_bridge.job_events TO sop_qa_gate_owner;
GRANT SELECT, UPDATE(metadata_json) ON ai_platform.ai_coding_bridge_commands TO sop_qa_gate_owner;
ALTER TABLE ai_platform.ai_coding_bridge_commands ENABLE ROW LEVEL SECURITY;
CREATE POLICY qa_job_gate_read ON ai_task_bridge.jobs FOR SELECT TO sop_qa_gate_owner
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE');
CREATE POLICY qa_job_gate_lock ON ai_task_bridge.jobs FOR UPDATE TO sop_qa_gate_owner
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE')
 WITH CHECK (false); -- FOR UPDATE lock needs privilege, actual mutation is denied.
CREATE POLICY qa_event_gate_read ON ai_task_bridge.job_events FOR SELECT TO sop_qa_gate_owner
 USING (EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_event_gate_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_gate_owner
 WITH CHECK (kind='SOP_READ_QA_ENTRY_VERIFIED' AND sender='sop-qa-entry-gate'
   AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_command_gate_read ON ai_platform.ai_coding_bridge_commands FOR SELECT TO sop_qa_gate_owner
 USING (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY');
CREATE POLICY qa_command_gate_update ON ai_platform.ai_coding_bridge_commands FOR UPDATE TO sop_qa_gate_owner
 USING (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY')
 WITH CHECK (external_command_id='sop-command-entry-qa:'||id::text AND instruction='QA_NOOP_READ_ONLY');
GRANT SELECT(id,external_id,idempotency_key,source) ON ai_task_bridge.jobs TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
CREATE POLICY qa_writer_job_scope ON ai_task_bridge.jobs FOR SELECT TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver
 USING (external_id='sop-job-entry-qa:'||id::text AND idempotency_key=external_id AND source='AI_CORE');
-- Each writer can only append its own evidence category, never update/delete or impersonate another.
GRANT INSERT(job_id,event_id,kind,sender,payload) ON ai_task_bridge.job_events
 TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
CREATE POLICY qa_assignment_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_assigner
 WITH CHECK (kind='SOP_READ_QA_ASSIGNMENT' AND sender='sop-qa-authority' AND event_id LIKE 'sop-read-assignment:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_receipt_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_verifier
 WITH CHECK (kind='SOP_READ_QA_VERIFIED' AND sender='sop-qa-authority' AND event_id LIKE 'sop-read-verified:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
CREATE POLICY qa_ack_insert ON ai_task_bridge.job_events FOR INSERT TO sop_qa_receiver
 WITH CHECK (kind='SOP_READ_QA_INDEPENDENT_ACK' AND sender='sop-qa-independent-receiver' AND event_id LIKE 'sop-read-ack:qa-role-%' AND EXISTS (SELECT 1 FROM ai_task_bridge.jobs j WHERE j.id=job_id));
GRANT EXECUTE ON FUNCTION sop_entry_qa.record_entry(uuid,jsonb,text),
 sop_entry_qa.release_core_command(uuid,uuid,jsonb,text) TO sop_qa_gate_owner;
-- Gateway can only request an exact event. No caller-defined expected JSON or fingerprint.
-- Dedicated QA gateway is bound to the one synthetic executor; never generalize this role to live workers.
CREATE FUNCTION sop_entry_qa.authority_release(p_job uuid,p_command uuid,p_event text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE b jsonb; f text; j uuid;
BEGIN
 IF COALESCE(p_event,'') !~ '^qa-role-[a-z0-9-]{1,50}$' THEN
   RETURN jsonb_build_object('released',false,'reason','AUTHORITY_SCOPE_DENIED'); END IF;
 SELECT id INTO j FROM ai_task_bridge.jobs
  WHERE id=p_job AND owner='qa-executor' AND status='RUNNING' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('released',false,'reason','AUTHORITY_JOB_DENIED'); END IF;
 SELECT payload INTO b FROM ai_task_bridge.job_events
  WHERE job_id=p_job AND event_id='sop-read-assignment:'||p_event
  AND kind='SOP_READ_QA_ASSIGNMENT' AND sender='sop-qa-authority';
 IF b IS NULL OR b->>'executorId' IS DISTINCT FROM 'qa-executor'
  OR b->>'coreCommandId' IS DISTINCT FROM p_command::text
  OR b->>'eventId' IS DISTINCT FROM p_event THEN
  RETURN jsonb_build_object('released',false,'reason','AUTHORITY_ASSIGNMENT_DENIED'); END IF;
 SELECT payload->>'fingerprint' INTO f FROM ai_task_bridge.job_events
  WHERE job_id=p_job AND event_id='sop-read-verified:'||p_event
  AND kind='SOP_READ_QA_VERIFIED' AND sender='sop-qa-authority';
 IF f IS NULL THEN RETURN jsonb_build_object('released',false,'reason','AUTHORITY_RECEIPT_MISSING'); END IF;
 RETURN sop_entry_qa.release_core_command(p_job,p_command,b,f);
END $$;
ALTER FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) OWNER TO sop_qa_gate_owner;
REVOKE ALL ON FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sop_entry_qa.authority_release(uuid,uuid,text) TO sop_qa_gateway;

CREATE TABLE sop_entry_qa.http_seed(binding jsonb NOT NULL);
INSERT INTO sop_entry_qa.http_seed VALUES (
 jsonb_build_object('scope','SOP_READ_JOB_START_QA','environment','CST-DEV','policyVersion','1.2.2',
 'policyCommit','ba367396384838cf99d226d2b68236f690011170','phase','start','jobId','a1000000-0000-4000-8000-000000000001',
 'eventId','qa-role-http-boundary','baseSha',repeat('1',40),'projectGuidanceBlob',repeat('2',40),'checkpointRef','qa-http-current',
 'executorId','qa-executor','leaseToken','a1000000-0000-4000-8000-000000000003','coreCommandId','a1000000-0000-4000-8000-000000000002',
 'coreClaimToken','a1000000-0000-4000-8000-000000000004'));
INSERT INTO ai_task_bridge.jobs(id,source,external_id,idempotency_key,title,status,owner,lease_token,lease_until)
SELECT (binding->>'jobId')::uuid,'AI_CORE','sop-job-entry-qa:'||(binding->>'jobId'),'sop-job-entry-qa:'||(binding->>'jobId'),
'HTTP QA','RUNNING','qa-executor',(binding->>'leaseToken')::uuid,clock_timestamp()+interval '10 minutes' FROM sop_entry_qa.http_seed;
INSERT INTO ai_platform.ai_coding_bridge_commands(id,external_command_id,source,command_type,instruction,authority_json,metadata_json,status)
SELECT (binding->>'coreCommandId')::uuid,'sop-command-entry-qa:'||(binding->>'coreCommandId'),'chatgpt','INSTRUCTION','QA_NOOP_READ_ONLY',
'{"approvedActions":["read"],"scope":"SOP_READ_COMMAND_RELEASE_QA_ONLY"}',
jsonb_build_object('qaHubJobId',binding->>'jobId','assignedClientId','qa-executor','claimedBy','qa-executor',
'claimToken',binding->>'coreClaimToken','claimLeaseExpiresAt',(clock_timestamp()+interval '10 minutes')::text),'PROCESSING'
FROM sop_entry_qa.http_seed;
GRANT USAGE ON SCHEMA sop_entry_qa TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;
GRANT SELECT ON sop_entry_qa.http_seed TO sop_qa_assigner,sop_qa_verifier,sop_qa_receiver;

QA_SQL

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=qa-hub -addext 'subjectAltName=DNS:qa-hub' -keyout "$tmp/hub/server.key" -out "$tmp/hub/server.crt" >/dev/null 2>&1
cp "$tmp/hub/server.crt" "$tmp/client/server.crt"
chmod 755 "$tmp/hub" "$tmp/client"
chmod 444 "$tmp/hub/"* "$tmp/client/"*
adminpw=$(openssl rand -hex 32); gatewaypw=$(openssl rand -hex 32); assignpw=$(openssl rand -hex 32); verifypw=$(openssl rand -hex 32); receiverpw=$(openssl rand -hex 32); token=$(openssl rand -hex 48)
printf "CREATE ROLE qa_gateway_login LOGIN PASSWORD '%s'; GRANT sop_qa_gateway TO qa_gateway_login;
CREATE ROLE qa_assigner_login LOGIN PASSWORD '%s'; GRANT sop_qa_assigner TO qa_assigner_login;
CREATE ROLE qa_verifier_login LOGIN PASSWORD '%s'; GRANT sop_qa_verifier TO qa_verifier_login;
CREATE ROLE qa_receiver_login LOGIN PASSWORD '%s'; GRANT sop_qa_receiver TO qa_receiver_login;
" "$gatewaypw" "$assignpw" "$verifypw" "$receiverpw" >> "$tmp/setup.sql"
docker network create --internal "$net" >/dev/null
docker run -d --rm --pull never --name "$db" --network "$net" --network-alias qa-db --memory 256m --cpus .3 --pids-limit 64 -e POSTGRES_PASSWORD="$adminpw" -e POSTGRES_HOST_AUTH_METHOD=scram-sha-256 69bacad2d537 >/dev/null
for i in $(seq 1 30); do if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 < "$tmp/setup.sql" >/dev/null
write_event(){ local login=$1 pw=$2 kind=$3 sender=$4 prefix=$5; docker exec -i -e PGPASSWORD="$pw" "$db" psql -X -h 127.0.0.1 -U "$login" -d postgres -v ON_ERROR_STOP=1 -v kind="$kind" -v sender="$sender" -v prefix="$prefix" <<'PSQL'
INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload)
SELECT (binding->>'jobId')::uuid, :'prefix'||(binding->>'eventId'), :'kind', :'sender',
 CASE WHEN :'kind'='SOP_READ_QA_ASSIGNMENT' THEN binding ELSE binding||jsonb_build_object('fingerprint',repeat('c',64)) END
FROM sop_entry_qa.http_seed;
PSQL
}
write_event qa_assigner_login "$assignpw" SOP_READ_QA_ASSIGNMENT sop-qa-authority sop-read-assignment:
write_event qa_verifier_login "$verifypw" SOP_READ_QA_VERIFIED sop-qa-authority sop-read-verified:
docker run -d --rm --pull never --name "$hub" --network "$net" --network-alias qa-hub --memory 256m --cpus .3 --pids-limit 64 --cap-drop ALL --security-opt no-new-privileges --mount type=bind,src="$tmp/hub",dst=/qa,readonly -e CST_SOP_HTTP_QA=1 -e APP_ENV=development -e QA_TOKEN="$token" -e QA_DB_HOST=qa-db -e QA_DB_USER=qa_gateway_login -e QA_DB_PASSWORD="$gatewaypw" --entrypoint node e131d60b8a3014ec7a863b83d6d49a2928bf67b86ddc2e8e084a958e63f39c85 /qa/server.cjs >/dev/null
for i in $(seq 1 20); do if docker logs "$hub" 2>/dev/null | grep -q QA_TLS_GATEWAY_READY; then break; fi; sleep 1; done
docker logs "$hub" 2>&1 | grep QA_TLS_GATEWAY_READY
client(){ docker run --rm --pull never --network "$net" --memory 128m --cpus .3 --pids-limit 64 --cap-drop ALL --security-opt no-new-privileges --mount type=bind,src="$tmp/client",dst=/qa,readonly -e QA_TOKEN="$token" --entrypoint node a9d814935b3ed98cd760755b071cc5a51f76a6382f1cef557ba548f2cbe92894 /qa/client.cjs "$1"; }
client before
write_event qa_receiver_login "$receiverpw" SOP_READ_QA_INDEPENDENT_ACK sop-qa-independent-receiver sop-read-ack:
client after
docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN IF (SELECT count(*) FROM ai_task_bridge.job_events WHERE kind='SOP_READ_QA_ENTRY_VERIFIED')<>1 OR
  NOT (SELECT metadata_json ? 'sopReadReleaseQa' FROM ai_platform.ai_coding_bridge_commands WHERE id='a1000000-0000-4000-8000-000000000002')
 THEN RAISE EXCEPTION 'atomic readback failed'; END IF; RAISE NOTICE 'PASS durable_atomic_readback'; END $$;
SQL
printf 'HTTP_TLS_DB_LOGIN_BOUNDARY_8_OF_8_PASS\n'
cleanup
trap - EXIT
docker ps -a --filter name="$n" --format '{{.Names}}'
docker network ls --filter name="$net" --format '{{.Name}}'
test ! -e "$tmp"
printf 'HTTP_QA_CLEANUP_PASS\n'
