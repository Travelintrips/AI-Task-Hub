// In-process read-only verification for a separately enrolled CST-DEV job.
// Identity is bound to the local supervisor, never taken from a report or PR body.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {canonicalJson, evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {readB00106RecoveryGithubReview, requireB00106RecoveryGithubReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {readSuccessorRootProtectedFile, SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {verifyExpiredInitialReviewedSource} from './b00106-expired-initial-reviewed-source.mjs';
import {ACTUAL_SCOPE_SHA} from './b00106-expired-initial-admin-authority.mjs';
import {ARCHIVAL_POLICY_SHA} from './b00106-archival-admin-authority.mjs';
import {requireDeterministicReviewGates} from './b00106-deterministic-review-report.mjs';
import {compareV4Ledger} from './b00106-automated-ledger.mjs';
import {X509Certificate} from 'node:crypto';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const profilePath = SUCCESSOR_ACTIVATION_ROOT + '/automated-review/window.json';
const deny = code => { throw Error('B00106_AUTO_REVIEW_' + code) };
const fields = ['kind','environment','scopeSha256','policySha256','successorId','unit',
  'issuedAt','expiresAt','sourceManifest','sourceManifestSha256'];
const exactTime = value => {
  const t = Date.parse(value);
  if (!Number.isFinite(t) || new Date(t).toISOString() !== value) deny('CLOCK');
  return t;
};

export function requireAutomatedReviewGates(env) {
  requireDeterministicReviewGates(env);
  if (env.B00106_AUTOMATED_REVIEW_ENABLED !== 'true' ||
      env.PUBLIC_APP_BASE_URL !== 'https://dev-ai-task.cstlogistic.co.id' ||
      env.CI !== undefined || Object.keys(env).some(k => k.startsWith('B00106_') && k.includes('FIXTURE')) ||
      ['DATABASE_URL','SUPABASE_DATABASE_URL','SUPABASE_SERVICE_ROLE_KEY','NODE_OPTIONS','NODE_PATH']
        .some(k => env[k] !== undefined)) deny('ISOLATED_DEV_READER_REQUIRED');
}

export function checkReviewWindow(w, scope, now) {
  if (!w || !Number.isSafeInteger(now) || Object.keys(w).length !== fields.length || !fields.every(k=>Object.hasOwn(w,k)) ||
      w.kind !== 'CST_B00106_AUTOMATED_READ_ONLY_WINDOW_V3' || w.environment !== 'CST-DEV' ||
      w.scopeSha256 !== ACTUAL_SCOPE_SHA || evidenceHash(scope) !== ACTUAL_SCOPE_SHA ||
      w.policySha256 !== ARCHIVAL_POLICY_SHA || w.successorId !== scope.successorId ||
      typeof w.unit !== 'string' || !/^b00106-[a-z0-9-]{1,60}\.service$/.test(w.unit) ||
      w.unit === 'b00106-recovery-checkpoint.service' || !w.sourceManifest ||
      w.sourceManifestSha256 !== evidenceHash(w.sourceManifest)) deny('ENROLLMENT_REQUIRED');
  const start = exactTime(w.issuedAt), end = exactTime(w.expiresAt);
  if (start > now || now >= end || end - start > 15 * 60_000) deny('WINDOW_CLOSED');
}

export function checkSupervisor({unit, properties:p, pid, cgroup, invocation, credentials}) {
  const group = '/system.slice/' + unit;
  if (p.Id !== unit || p.Type !== 'oneshot' || p.Restart !== 'no' ||
      p.ProtectSystem !== 'strict' || p.NoNewPrivileges !== 'yes' ||
      p.ControlGroup !== group || cgroup !== '0::' + group ||
      p.MainPID !== String(pid) || !Number.isSafeInteger(pid) || pid < 2 ||
      !/^[a-f0-9]{32}$/.test(invocation ?? '') || p.InvocationID !== invocation ||
      credentials !== '/run/credentials/' + unit) deny('INDEPENDENT_UNIT_REQUIRED');
}

function checkContext(unit) {
  requireAutomatedReviewGates(process.env);
  const output = execFileSync('/usr/bin/systemctl', ['show','--no-pager',
    '--property=Id,Type,Restart,ProtectSystem,NoNewPrivileges,ControlGroup,MainPID,InvocationID',unit],
    {encoding:'utf8',timeout:2000,maxBuffer:8192,stdio:['ignore','pipe','ignore'],
     env:{PATH:'/usr/bin:/bin',LANG:'C'}});
  const properties = Object.fromEntries(output.trim().split('\n').map(l => l.split('=')));
  checkSupervisor({unit,properties,pid:process.pid,cgroup:readFileSync('/proc/self/cgroup','utf8').trim(),
    invocation:process.env.INVOCATION_ID,credentials:process.env.CREDENTIALS_DIRECTORY});
}

// Existing restricted approval reader only. Never fall back to an app DSN.
async function readOriginalV4Ledger(input) {
  const e = process.env;
  const caPem = e.B00106_DB_CA_PEM;
  const ca = new X509Certificate(caPem);
  if (!ca.ca || !ca.checkIssued(ca) || !ca.verify(ca.publicKey) ||
      !(Date.parse(ca.validFrom) <= Date.now() && Date.now() < Date.parse(ca.validTo)) ||
      caPem.trim() !== ca.toString().trim() ||
      evidenceHash(ca.raw) !== '807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa') deny('CA');
  const {connectB00106ApprovalReader} = await import('../../artifacts/api-server/src/lib/b00106-owner-approval-reader-tls-client.mjs');
  const host = e.B00106_APPROVAL_READER_DB_HOST;
  const client = await connectB00106ApprovalReader({settings:{
    host, port: Number(e.B00106_APPROVAL_READER_DB_PORT), database:'postgres',
    user:e.B00106_APPROVAL_READER_DB_USER, password:e.B00106_APPROVAL_READER_DB_PASSWORD,
    caPem, tlsServerName:host, caSha256:e.B00106_DB_CA_SHA256
  }});
  let failed = false;
  client.on('error', () => { failed = true });
  try {
    return await compareV4Ledger(client, input);
  } finally {
    await client.end();
    if (failed) deny('READER_CLOSED');
  }
}

export function checkReadTimes(window, registryAt, ledgerAt, now) {
  const first = exactTime(registryAt), second = exactTime(ledgerAt);
  if (!Number.isSafeInteger(now) || first < exactTime(window.issuedAt) ||
      first > second || second > now || now - first > 10000 ||
      now >= exactTime(window.expiresAt)) deny('STALE_READ');
}

// The caller supplies no data to the live entrypoint. The closure below is
// private to the verifier and cannot authorize an action via serialized JSON.
export async function openAutomatedReview(scope) {
  requireAutomatedReviewGates(process.env);
  if (process.platform !== 'linux' || process.geteuid?.() !== 0 || Number(process.versions.node.split('.')[0]) < 22) deny('HOST_REQUIRED');
  const load = () => readSuccessorRootProtectedFile(profilePath, 8192);
  const bytes = await load();
  const window = JSON.parse(bytes);
  if (canonicalJson(window) + '\n' !== bytes.toString('utf8')) deny('CANONICAL_ENROLLMENT');
  checkReviewWindow(window,scope,Date.now());
  checkContext(window.unit);
  const {sourceManifest:m} = window;
  await verifyExpiredInitialReviewedSource({sourceManifest:m, sourceRoot:root,
    approval:{reviewHead:m.reviewHead,reviewMerge:m.reviewMerge,sourceManifestSha256:window.sourceManifestSha256}});
  const current = {prNumber:449,candidateSha:m.reviewHead,expectedMergeSha:m.reviewMerge};
  const original = {prNumber:438,candidateSha:scope.originalCandidateSha,expectedMergeSha:scope.originalMergeSha};
  const [technical, previous] = await Promise.all([current,original].map(r => readB00106RecoveryGithubReview(r)));
  async function recheck() {
    checkContext(window.unit);
    if (!(await load()).equals(bytes)) deny('ENROLLMENT_CHANGED');
    checkReviewWindow(window,scope,Date.now());
    requireB00106RecoveryGithubReview(technical,current);
    requireB00106RecoveryGithubReview(previous,original);
  }
  await recheck();
  let observerChecked = false, consumed = false, checkedLedger, finished = false;
  return Object.freeze({
    async requireObserverWindow(client) {
      await recheck();
      const q = await client.query(`SELECT rolvaliduntil > clock_timestamp()
        AND rolvaliduntil <= $1::timestamptz AS bounded FROM pg_roles
        WHERE rolname = current_user AND current_user = session_user`, [window.expiresAt]);
      if (q.rowCount !== 1 || q.rows[0]?.bounded !== true) deny('OBSERVER_WINDOW');
      observerChecked = true;
    },
    async compare({snapshot,sourceCommit}) {
      if (!observerChecked || consumed || sourceCommit !== m.reviewHead) deny('SOURCE_OR_REPLAY');
      consumed = true;
      await recheck();
      const ledger = await readOriginalV4Ledger({
        scope, reservation:snapshot.events[0].payload, reviewEvidence:previous
      });
      await recheck();
      checkReadTimes(window,snapshot.observedAt,ledger.observedAt,Date.now());
      checkedLedger = ledger;
      return ledger;
    },
    async finish(comparison, ledger) {
      if (finished || !consumed || !checkedLedger || checkedLedger !== ledger) deny('SOURCE_OR_REPLAY');
      finished = true;
      await recheck();
      const {report,reportSha256} = comparison;
      checkReadTimes(window,report.observedAt,ledger.observedAt,Date.now());
      if (report.sourceCommit !== m.reviewHead || reportSha256 !== evidenceHash(report) ||
          report.scopeSha256 !== ACTUAL_SCOPE_SHA || report.successorId !== scope.successorId ||
          report.evidenceMatches !== true || report.decision !== 'HOLD' ||
          report.jobSha256 !== scope.expectedJobSha256 || report.eventsSha256 !== scope.expectedEventsSha256 ||
          report.archiveFileSha256 !== scope.initialArchiveFileSha256 || report.journalFileSha256 !== scope.coordinatorJournalFileSha256 ||
          report.confirmationRecordSha256 !== ledger.confirmationRecordSha256) deny('BINDING');
      // Only a summary for the local supervisor. No bearer token or portable
      // attestation and no input to either V1 acceptance or execution.
      return Object.freeze({kind:'CST_B00106_AUTOMATED_READ_ONLY_RESULT_V3',environment:'CST-DEV',
        verification:'MATCH', sourceCommit:m.reviewHead, scopeSha256:ACTUAL_SCOPE_SHA,
        observedAt:report.observedAt, ledgerObservedAt:ledger.observedAt,
        comparisonSha256:reportSha256, runSha256:evidenceHash({reportSha256,ledger,
          windowSha256:evidenceHash(bytes),invocation:process.env.INVOCATION_ID}),
        archiveCount:8, originalEventCount:2, v4LedgerMatched:true,
        decision:'HOLD', nativeOriginAuthenticated:false, ownerDecisionAuthorized:false,
        liveApplyAuthorized:false, grantsClaim:false, grantsExecution:false, grantsResult:false, grantsAck:false});
    }
  });
}
