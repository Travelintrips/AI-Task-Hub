import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createB00106OwnerRuntimePorts} from '../../artifacts/api-server/src/lib/b00106-owner-runtime-ports.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const policy=readFileSync(path.join(root,'AGENTS.md'),'utf8');
const begin='### OWNER-APPROVED EXCEPTION — B001-06 CST-DEV dedicated PostgreSQL roles (7 Dec 2026)';
const end='### MANDATORY PRE-CODE VALIDATION';
const first=policy.indexOf(begin);
const next=policy.indexOf(end,first);
assert.ok(first>0&&next>first,'exception must follow global strict SDK rule');
const section=policy.slice(first,next);
const lib='artifacts/api-server/src/lib/';
const allow=[
 'b00106-issuer-tls-client.mjs',
 'b00106-owner-rate-tls-client.mjs',
 'b00106-owner-approval-reader-tls-client.mjs',
 'b00106-owner-approval-writer-tls-client.mjs',
 'b00106-owner-confirmed-consent-db.mjs',
 'b00106-v2-event13-tls-client.mjs',
 'b00106-single-review-tls-connector.mjs'
].map(n=>lib+n).sort();

test('approved pg exception identifies exactly seven B001-06 server-only connectors',()=>{
 assert.match(policy.slice(0,first),/ALL data persistence MUST use Supabase client only/);
 assert.match(policy.slice(0,first),/NO other DB SDKs allowed/);
 const entries=section.split(/\r?\n/).filter(l=>l.startsWith('- ')&&l.includes('.mjs'))
  .map(l=>l.match(/artifacts\/api-server\/src\/lib\/[\w.-]+\.mjs/)?.[0]).sort();
 assert.deepEqual(entries,allow);
 assert.equal(entries.some(x=>x.includes('*')),false);
 const dir=path.join(root,lib);
 const usingPg=readdirSync(dir)
  .filter(f=>f.startsWith('b00106-')&&f.endsWith('.mjs')&&!f.includes('test')&&!f.includes('-qa.'))
  .filter(f=>/\bimport\s+pg\s+from\s+['"]pg['"]/.test(readFileSync(path.join(dir,f),'utf8')))
  .map(f=>lib+f).sort();
 assert.deepEqual(usingPg,allow);
});
test('Owner seventh connector exception is exact source-only and not runtime authority',()=>{
 const p='b00106-single-review-tls-connector.mjs';
 const src=readFileSync(path.join(root,lib,p),'utf8');
 assert.match(section,/one seventh, separately/);
 assert.match(section,/SOURCE-ONLY, default-OFF, CST-DEV-only/);
 assert.match(section,/grants \*\*no\*\* database password provisioning/);
 assert.match(section,/existing dedicated nonce LOGIN identity/);
 assert.match(section,/exact seven-file enumeration/);
 assert.match(section,/six existing connector/);
 assert.match(src,/B00106_SINGLE_OPENCLAW_REVIEW_ENABLED!=='true'/);
 assert.match(src,/rejectUnauthorized:true/);
 assert.match(src,/createB00106SingleReviewNoncePort/);
 assert.doesNotMatch(src,/\bALTER ROLE\b|\bCREATE ROLE\b|\bINSERT INTO\b/);
});
test('8 Dec Owner scope admits only one dormant sixth connector, not activation',()=>{
 const adapter=readFileSync(path.join(root,lib,'b00106-v2-event13-tls-client.mjs'),'utf8');
 assert.match(section,/On 8 Dec 2026 the single human Owner approved exactly ONE additional/);
 assert.match(section,/source-only, default-OFF, CST-DEV-only/);
 assert.match(section,/B00106_EVENT13_WRITER_CONNECT_ENABLED=true/);
 assert.match(section,/NOLOGIN/);
 assert.match(section,/does NOT authorize making it LOGIN/);
 assert.match(adapter,/process\.env\.B00106_EVENT13_WRITER_CONNECT_ENABLED!=='true'/);
 assert.match(adapter,/requireB00106Event13DedicatedWriterPrincipal/);
 assert.match(adapter,/releaseDecision!=='NO_GO_LIVE_CUSTODY_AND_POSTCOMMIT_READBACK_REQUIRED'/);
 assert.doesNotMatch(adapter,/\bINSERT\s+INTO\b|\bALTER\s+ROLE\b|\bCREATE\s+ROLE\b/i);
});
test('exception remains direct CST-DEV Supabase only with strict database boundaries',()=>{
 for(const phrase of ['xssrfshdrtdfupgqwfdw',
  'db.xssrfshdrtdfupgqwfdw.supabase.co','5432','NOINHERIT',
  'NOBYPASSRLS','FORCE RLS','current_user=session_user',
  'No admin, service-role','fallback endpoint','or PROD use',
  'Any new connector, scope expansion']){
  assert.ok(section.includes(phrase),'Missing scope boundary: '+phrase);
 }
 assert.match(section,/Supabase PostgreSQL remains the \*\*only\*\*\s*database/);
 assert.match(section,/does not approve runtime activation/);
});
test('SDK decision does not activate OTP, consent, claim or ACK',()=>{
 for(const k of ['B00106_OWNER_OTP_ISSUE_ENABLED',
  'B00106_OWNER_OTP_HTTP_BINDING_ENABLED',
  'B00106_CONFIRMED_CONSENT_STAGE_ENABLED']){
  assert.ok(section.includes(k));
 }
 assert.ok(section.includes('claim, lease'));
 assert.ok(section.includes('worker, result, ACK'));
 assert.deepEqual(Object.keys(createB00106OwnerRuntimePorts({
  env:{NODE_ENV:'development',APP_ENV:'development'}
 })),[]);
 assert.deepEqual(Object.keys(createB00106OwnerRuntimePorts({
  env:{NODE_ENV:'production',APP_ENV:'production'}
 })),[]);
});
test('consent schema stays with existing AI Task audit foreign key',()=>{
 const src=readFileSync(path.join(root,'scripts/dev/b00106-owner-confirmed-consent-dormant.sql'),'utf8');
 assert.match(src,/CREATE TABLE ai_task_bridge\.b00106_owner_confirmed_consents/);
 assert.match(src,/REFERENCES ai_task_bridge\.b00106_owner_approval_evidence\(event_id\)/);
 assert.ok(policy.indexOf('# Sport Center Jakarta')>next);
 assert.match(policy.slice(policy.indexOf('# Sport Center Jakarta')),/sport_center/);
});