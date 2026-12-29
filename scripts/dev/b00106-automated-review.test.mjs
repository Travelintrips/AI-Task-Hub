// No live reader, host configuration, network or approval in this suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {ARCHIVAL_POLICY_SHA} from './b00106-archival-admin-authority.mjs';
import {compareV4Ledger} from './b00106-automated-ledger.mjs';
import {checkReviewWindow, checkSupervisor, checkReadTimes, requireAutomatedReviewGates} from './b00106-automated-review.mjs';

const scope = JSON.parse(readFileSync(new URL('../../docs/ops/b00106-expired-initial-reconciliation-scope.json',import.meta.url)));
const now = Date.parse('2026-12-16T14:00:00.000Z');
const iso = delta => new Date(now + delta).toISOString();
const unit = 'b00106-qa-reader.service';
const sourceManifest = {kind:'B00106_EXPIRED_INITIAL_REVIEWED_SOURCE',
  reviewHead:'a'.repeat(40),reviewMerge:'b'.repeat(40),treeSha:'c'.repeat(40)};
const w = {kind:'CST_B00106_AUTOMATED_READ_ONLY_WINDOW_V3',environment:'CST-DEV',
  scopeSha256:ACTUAL_SCOPE_SHA,policySha256:ARCHIVAL_POLICY_SHA,successorId:scope.successorId,
  issuedAt:iso(-30000),expiresAt:iso(60000),unit,sourceManifest,sourceManifestSha256:evidenceHash(sourceManifest)};
const env = {NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',
  B00106_AUTOMATED_REVIEW_ENABLED:'true',B00106_DETERMINISTIC_REVIEW_ENABLED:'true',
  B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',
  AI_TASK_DEV_B00106_WORKER_EXECUTE:'false',AI_TASK_DEV_B00106_EXECUTE:'false',
  AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',B00106_SUCCESSOR_COORDINATOR_ENABLED:'false',
  B00106_SUCCESSOR_RECEIVER_EXECUTE:'false',AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED:'false'};

test('automatic mode refuses a bare CLI invocation before touching the host or network',()=>{
  const entry = fileURLToPath(new URL('./b00106-expired-initial-reconcile.mjs',import.meta.url));
  const r = spawnSync(process.execPath,[entry,'automated-review'],{encoding:'utf8',env:{},timeout:10000});
  assert.equal(r.status,2);
  assert.equal(r.stdout,'');
  assert.match(r.stderr,/EXPLICIT_READ_ONLY_DEV_GATES_REQUIRED/);
});

test('all flags, DEV target and read-only isolation required',()=>{
  requireAutomatedReviewGates(env);
  for (const k of Object.keys(env)) assert.throws(()=>requireAutomatedReviewGates({...env,[k]:undefined}));
  for (const k of ['DATABASE_URL','SUPABASE_DATABASE_URL','SUPABASE_SERVICE_ROLE_KEY','NODE_OPTIONS','NODE_PATH',
    'B00106_ARCHIVAL_ADMIN_ENABLED','B00106_ARCHIVAL_ADMIN_APPLY_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_ENABLED',
    'B00106_SUCCESSOR_OTP_FIXTURE_ENABLED','CI','NODE_TEST_CONTEXT']) {
    assert.throws(()=>requireAutomatedReviewGates({...env,[k]:'true'}));
  }
});

test('enrollment is scoped to this incident, source and a maximum of 15 minutes',()=>{
  checkReviewWindow(w,scope,now);
  checkReviewWindow({...w,expiresAt:iso(870000)},scope,now);
  for (const change of [{...w,issuedAt:iso(1)},{expiresAt:iso(0)},{expiresAt:iso(870001)},
    {scopeSha256:'0'.repeat(64)},{environment:'PROD'},{successorId:'unrelated'},{policySha256:''},
    {unit:'b00106-recovery-checkpoint.service'},{unit:'other.service'},{sourceManifest:{}},
    {sourceManifestSha256:'0'.repeat(64)},{grantsExecution:true},{issuedAt:'today'}]) {
    assert.throws(()=>checkReviewWindow({...w,...change},scope,now),/B00106_AUTO_REVIEW/);
  }
  assert.throws(()=>checkReviewWindow(w,{...scope,expectedEventCount:3},now));
});

test('supervisor must bind the current process to a separate non-restarting read-only unit',()=>{
  const invocation = '1'.repeat(32), group = '/system.slice/' + unit;
  const properties = {Id:unit,Type:'oneshot',Restart:'no',ProtectSystem:'strict',NoNewPrivileges:'yes',
    ControlGroup:group,MainPID:'1000',InvocationID:invocation};
  const context = {unit,properties,pid:1000,cgroup:'0::'+group,invocation,credentials:'/run/credentials/'+unit};
  checkSupervisor(context);
  for(const k of Object.keys(properties)) assert.throws(()=>checkSupervisor({...context,properties:{...properties,[k]:'changed'}}));
  for(const changes of [{pid:1},{pid:1001},{cgroup:'0::/user.slice'},{invocation:null},{credentials:'/tmp'}]) {
    assert.throws(()=>checkSupervisor({...context,...changes}));
  }
});

test('reject observations outside the window, out of order, or over ten seconds old',()=>{
  checkReadTimes(w,iso(-10000),iso(-1),now);
  for (const [first,last,t] of [[-10001,-1,now],[-30001,-30000,now-30000],[-1,1,now],
    [-1,-2,now],[59000,60000,now+60000]]) {
    assert.throws(()=>checkReadTimes(w,iso(first),iso(last),t));
  }
});

const principal = {actor:'ai_task_b00106_owner_approval_reader_dev',login:'ai_task_b00106_owner_approval_reader_dev',
  ro:true,rr:true,tls:true,scoped:true,restricted:true};
for (const field of [...Object.keys(principal),'no confirmation','duplicate confirmation','query error']) {
  test('dedicated reader rolls back on '+field, async()=>{
    const calls = [];
    const client = {async query(sql) {
      calls.push(sql);
      if (sql.includes('pg_roles')) return {rowCount:1,rows:[field in principal ? {...principal,[field]:false} : principal]};
      if (sql.startsWith('SELECT ')) {
        if (field === 'query error') throw Error('READ_ERROR');
        const rows = field === 'duplicate confirmation' ? [{},{}] : [];
        return {rowCount:rows.length,rows};
      }
    }};
    await assert.rejects(compareV4Ledger(client,{}),/B00106_AUTO_LEDGER_|READ_ERROR/);
    assert.equal(calls[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    assert.equal(calls.at(-1),'ROLLBACK');
    assert.ok(calls.every(s=>/^(BEGIN |SET LOCAL |\s*SELECT |ROLLBACK$)/.test(s)));
  });
}

test('new authorized window triggers only the disabled-by-default one-shot comparison',()=>{
  const unitText = ext => readFileSync(new URL('../../deploy/hostinger/b00106-automated-review.'+ext,import.meta.url),'utf8');
  const path = unitText('path'), service = unitText('service');
  assert.match(path,/^PathChanged=\/etc\/ai-task\/b00106-successor-activation\/automated-review\/window\.json$/m);
  assert.match(path,/^Unit=b00106-automated-review\.service$/m);
  assert.doesNotMatch(path,/PathExists=|OnCalendar=|WantedBy=/);
  assert.deepEqual(service.match(/^Exec.*$/gm),['ExecStart=/usr/bin/env node scripts/dev/b00106-expired-initial-reconcile.mjs automated-review']);
  assert.match(service,/B00106_AUTOMATED_REVIEW_ENABLED=false/);
  for (const line of ['Type=oneshot','Restart=no','ProtectSystem=strict','NoNewPrivileges=true']) {
    assert.ok(service.split('\n').includes(line));
  }
  const settings = Object.fromEntries(service.split('\n').filter(l=>l.startsWith('Environment='))
    .flatMap(l=>l.slice(12).split(' ')).map(kv=>kv.split('=')));
  assert.throws(()=>requireAutomatedReviewGates(settings));
  requireAutomatedReviewGates({...settings,B00106_AUTOMATED_REVIEW_ENABLED:'true'});
  assert.doesNotMatch(service,/apply|archival-preflight|PASSWORD=|DATABASE_URL=|WantedBy=/);
});
