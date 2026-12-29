// CST-DEV B001-06. Compare the original V4 consent against the archived
// reservation. No issue, confirmation, reservation or writer port.
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as parent} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_ACTION, inspectSuccessorReservationIntent} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {inspectB00106SuccessorConsent} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';

const role = 'ai_task_b00106_owner_approval_reader_dev';
const deny = code => { throw Error('B00106_AUTO_LEDGER_' + code) };
const guard = `
 SELECT current_user::text AS actor, session_user::text AS login,
 current_setting('transaction_read_only')='on' AS ro,
 current_setting('transaction_isolation')='repeatable read' AS rr,
 r.rolcanlogin AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole
 OR r.rolcreatedb OR r.rolreplication) AND NOT EXISTS
 (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS scoped,
 (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
 (SELECT count(*)=3 FROM pg_class c WHERE c.relrowsecurity AND c.relforcerowsecurity
 AND has_any_column_privilege(current_user,c.oid,'SELECT')
 AND NOT has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES')
 AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER')
 AND CASE WHEN current_setting('server_version_num')::int>=170000
 THEN NOT has_table_privilege(current_user,c.oid,'MAINTAIN') ELSE true END
 AND c.oid IN ('ai_task_bridge.b00106_recovery_otp_issues'::regclass,
 'ai_task_bridge.b00106_recovery_otp_attempts'::regclass,
 'ai_task_bridge.b00106_recovery_otp_confirmations'::regclass)) AS restricted
 FROM pg_roles r WHERE r.rolname=current_user`;
const common = 'job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256';
const attempt = common + ',consent_sha256,otp_attempt_sha256';
const reads = [
  ['confirmation', attempt + ',confirmed_at'],
  ['issue', common + ',owner_session_sha256,issued_at,expires_at,created_at'],
  ['attempt', attempt + ',attempted_at']
];
const manifestFields = ['successorId','candidateSha','reviewEvidenceSha256','parentRowSha256',
  'historySha256','oldFenceSha256','predecessorAcceptanceSha256','exclusionSha256','action'];

function one(q, code) {
  if (q?.rowCount !== 1 || q.rows?.length !== 1) deny(code);
  return q.rows[0];
}

// Comparison only. Supplying a client to this function cannot authenticate a
// principal or produce a portable receipt. The live entrypoint opens its own.
export async function compareV4Ledger(client, {scope, reservation, reviewEvidence}) {
  let began = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    began = true;
    await client.query("SET LOCAL TIME ZONE 'UTC'");
    const p = one(await client.query(guard), 'PRINCIPAL');
    if (p.actor !== role || p.login !== role ||
        !['ro','rr','scoped','tls','restricted'].every(k => p[k] === true)) deny('PRINCIPAL');
    // V4 permits several expired generations. Only a unique confirmation
    // selects the nonce for both the issue and its successful attempt.
    const records = {};
    for (const [key, fields] of reads) {
      const params = [parent, SUCCESSOR_ACTION];
      let sql = 'SELECT ' + fields + ' FROM ai_task_bridge.b00106_recovery_otp_' + key +
        's WHERE job_id=$1::uuid AND action=$2::text';
      if (key !== 'confirmation') {
        params.push(records.confirmation.issue_nonce_sha256);
        sql += ' AND issue_nonce_sha256=$3::text';
      }
      records[key] = one(await client.query(sql + ' LIMIT 2', params), 'EXACT_' + key.toUpperCase());
    }
    const observed = one(await client.query('SELECT clock_timestamp() AS observed'), 'DB_CLOCK').observed;
    if (!(observed instanceof Date) || !Number.isFinite(observed.getTime())) deny('DB_CLOCK');
    const authorizationManifest = Object.fromEntries(manifestFields.map(k => [k, reservation[k]]));
    const readback = inspectB00106SuccessorConsent({
      ...records, authorizationManifest, reviewEvidence, dbObservedAt: observed,
      historicalReceiptSha256: records.confirmation.historical_receipt_sha256
    });
    const plan = inspectSuccessorReservationIntent(readback.intent, observed);
    if (readback.exactLedgerBinding !== true || readback.successorId !== scope.successorId ||
        readback.manifestSha256 !== scope.originalAuthorizationManifestSha256 ||
        readback.confirmationRecordSha256 !== scope.originalConfirmationRecordSha256 ||
        readback.intent.candidateSha !== scope.originalCandidateSha ||
        plan.reservationSha256 !== scope.originalReservationSha256 ||
        evidenceHash(reservation) !== plan.reservationSha256) deny('RESERVATION_CHANGED');
    return Object.freeze({observedAt: observed.toISOString(), confirmationRecordSha256: readback.confirmationRecordSha256});
  } finally {
    if (began) await client.query('ROLLBACK');
  }
}
