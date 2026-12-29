import {execFileSync} from 'node:child_process';
import {canonicalJson, evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {checkReviewWindow} from './b00106-automated-review.mjs';
import {comparisonDigest} from './b00106-deterministic-review-report.mjs';
import {readSuccessorRootProtectedFile, SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';

const unit = 'b00106-automated-review.service';
const source = '66683111136caf40320198fab2cca640a489f779';
const merge = '77a7355e00d8d4e9743cc549428182065f02250c';
const path = SUCCESSOR_ACTIVATION_ROOT + '/automated-review/window.json';
const deny = code => { throw Error('B00106_AUTOMATIC_ARCHIVAL_' + code) };

function time(value) {
  const ms = Date.parse(value);
  if (!Number.isSafeInteger(ms) || new Date(ms).toISOString() !== value) deny('CLOCK');
  return ms;
}

// Pure validation for tests. Only the fixed local reader below supplies live evidence.
export function inspectJournal({scope,approval}, bytes, entries, now) {
  const window = JSON.parse(bytes);
  const windowSha256 = evidenceHash(bytes);
  checkReviewWindow(window, scope, now);
  if (approval.version !== 2 || approval.reviewWindowSha256 !== windowSha256 ||
      canonicalJson(window) + '\n' !== bytes.toString('utf8') || window.unit !== unit ||
      window.sourceManifest.reviewHead !== source || window.sourceManifest.reviewMerge !== merge ||
      time(window.issuedAt) < time(approval.issuedAt) || time(window.expiresAt) > time(approval.expiresAt))
    deny('WINDOW_BINDING');

  if (entries.length !== 1) deny('SINGLE_RESULT_REQUIRED');
  const entry = entries[0];
  const invocation = entry._SYSTEMD_INVOCATION_ID;
  if (entry._UID !== '0' || entry._SYSTEMD_UNIT !== unit || entry._TRANSPORT !== 'stdout' ||
      typeof invocation !== 'string' || !/^[a-f0-9]{32}$/.test(invocation) ||
      typeof entry.MESSAGE !== 'string' || entry.MESSAGE.length > 4096 ||
      typeof entry.__REALTIME_TIMESTAMP !== 'string' || !/^\d{16}$/.test(entry.__REALTIME_TIMESTAMP))
    deny('UNTRUSTED_SOURCE');

  const result = JSON.parse(entry.MESSAGE);
  const first = time(result.observedAt);
  const second = time(result.ledgerObservedAt);
  const written = Math.floor(Number(entry.__REALTIME_TIMESTAMP) / 1000);
  if (first < time(window.issuedAt) || second < first || written < second ||
      written - first > 10000 || now < written || now - first > 60000) deny('STALE');

  const {reportSha256} = comparisonDigest(scope,source,result.observedAt);
  const ledger = {observedAt:result.ledgerObservedAt,confirmationRecordSha256:scope.originalConfirmationRecordSha256};
  const runSha256 = evidenceHash({reportSha256,ledger,windowSha256,invocation});
  const expected = {
    kind:'CST_B00106_AUTOMATED_READ_ONLY_RESULT_V3',environment:'CST-DEV',
    verification:'MATCH',sourceCommit:source,scopeSha256:window.scopeSha256,
    observedAt:result.observedAt,ledgerObservedAt:result.ledgerObservedAt,
    comparisonSha256:reportSha256,runSha256,archiveCount:8,originalEventCount:2,
    v4LedgerMatched:true,decision:'HOLD',nativeOriginAuthenticated:false,
    ownerDecisionAuthorized:false,liveApplyAuthorized:false,grantsClaim:false,
    grantsExecution:false,grantsResult:false,grantsAck:false
  };
  if (entry.MESSAGE !== canonicalJson(expected)) deny('COMPARISON_CHANGED');
  return Object.freeze({statementSha256:runSha256, validUntil:Math.min(time(window.expiresAt),first+60000)});
}

export async function readAutomaticEvidence(authority) {
  if (process.env.B00106_ARCHIVAL_AUTOMATIC_EVIDENCE_ENABLED !== 'true') deny('DISABLED');
  const bytes = await readSuccessorRootProtectedFile(path,8192);
  const since = Math.floor(time(authority.approval.issuedAt)/1000);
  const output = execFileSync('/usr/bin/journalctl', [
    '--boot','--no-pager','--quiet','--output=json','--since=@'+since,
    '_SYSTEMD_UNIT='+unit,'_TRANSPORT=stdout','_UID=0'
  ], {encoding:'utf8',timeout:1500,maxBuffer:65536,stdio:['ignore','pipe','ignore'],
      env:{PATH:'/usr/bin:/bin',LANG:'C'}});
  const entries = output.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
  return inspectJournal(authority,bytes,entries,Date.now());
}
