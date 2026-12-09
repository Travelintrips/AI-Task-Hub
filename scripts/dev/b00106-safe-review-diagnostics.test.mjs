import test from 'node:test';
import assert from 'node:assert/strict';
import {safeB00106ReviewFailure} from './b00106-safe-review-diagnostics.mjs';
test('fixed stage identifies local, SSH, reviewer, nonce and replay failures',()=>{
 for(const stage of ['LOCAL_PREFLIGHT','SSH_PREFLIGHT','OPENCLAW_REVIEW','SSH_NONCE_TRANSFER','SSH_REPLAY_TEST']){
  const d=safeB00106ReviewFailure({stage,cause:'SSH_TRANSPORT_FAILED'});
  assert.equal(d.stage,stage);
  assert.equal(d.code,'SSH_TRANSPORT_UNAVAILABLE');
  assert.equal(d.releaseDecision,'NO_GO');
  assert.ok(Object.isFrozen(d));
 }
});
test('model timeout is separate from CLI exit and bad output',()=>{
 const stage='OPENCLAW_REVIEW';
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_REVIEW_CLI_TIMEOUT_OR_BUFFER_LIMIT'}).code,'OPENCLAW_TIMEOUT_OR_BUFFER_LIMIT');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_REVIEW_CLI_EXIT_NOT_ZERO'}).code,'OPENCLAW_CLI_EXIT_NONZERO');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_RAW_CLI_JSON_INVALID'}).code,'OPENCLAW_INVALID_JSON');
});
test('gateway identity and terminal evidence have distinct safe fail-closed codes',()=>{
 const stage='OPENCLAW_REVIEW';
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_VERIFIABLE_REVIEW_RUN_ID_REQUIRED'}).code,'OPENCLAW_GATEWAY_RUN_ID_MISSING');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_VERIFIABLE_TERMINAL_RECEIPT_REQUIRED'}).code,'OPENCLAW_TERMINAL_RECEIPT_MISSING');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_GATEWAY_RESULT_NOT_COMPLETED'}).code,'OPENCLAW_GATEWAY_RUN_NOT_COMPLETE');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_GATEWAY_FRAME_SCHEMA_UNSUPPORTED'}).code,'OPENCLAW_GATEWAY_FRAME_SCHEMA_MISMATCH');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_ONE_OPENCLAW_CAPTURE_GATEWAY_DELIVERY_PROJECTION_MISMATCH'}).code,'OPENCLAW_DELIVERY_PROJECTION_MISMATCH');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_SINGLE_OPENCLAW_REVIEW_AUTHENTICATED_READ_ONLY_GATEWAY_RUN_REQUIRED'}).code,'OPENCLAW_READ_ONLY_PROVENANCE_INVALID');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_OPENCLAW_REVIEW_ORIGIN_EXACT_SOURCE_REVIEW_STATEMENT_REQUIRED'}).code,'OPENCLAW_REVIEW_NOT_APPROVED_OR_FORMAT_INVALID');
 assert.equal(safeB00106ReviewFailure({stage,cause:'B00106_OPENCLAW_REVIEW_ORIGIN_TRUSTED_CLI_RESULT_NOT_PROVEN'}).code,'OPENCLAW_REVIEW_PROVENANCE_INVALID');
});
test('reviewer refusal and malformed reply have distinct bounded safe codes',()=>{
 const stage='OPENCLAW_REVIEW';
 for(const reason of ['READ_FAILED','SOURCE_INCOMPLETE','SECURITY_FINDING',
  'SHA_MISMATCH','OTHER']){
  const d=safeB00106ReviewFailure({stage,
   cause:'B00106_ONE_OPENCLAW_CAPTURE_REVIEWER_DECLINED_'+reason});
  assert.deepEqual(d,{stage,code:'REVIEWER_DECLINED_'+reason,releaseDecision:'NO_GO'});
 }
 const d=safeB00106ReviewFailure({stage,
  cause:'B00106_ONE_OPENCLAW_CAPTURE_REVIEWER_FORMAT_INVALID'});
 assert.equal(d.code,'REVIEWER_FORMAT_INVALID');
 assert.equal(d.releaseDecision,'NO_GO');
});
test('nonce transfer and replay never share the same diagnostic',()=>{
 assert.equal(safeB00106ReviewFailure({stage:'SSH_NONCE_TRANSFER',cause:'B00106_DELL_SSH_CAPTURE_VPS_DURABLE_NONCE_NOT_CONFIRMED'}).code,'SSH_NONCE_RECEIVER_DENIED');
 assert.equal(safeB00106ReviewFailure({stage:'SSH_REPLAY_TEST',cause:'B00106_DELL_SSH_CAPTURE_REPLAY_BLOCK_NOT_INDEPENDENTLY_PROVEN'}).code,'SSH_REPLAY_EVIDENCE_MISSING');
});
test('untrusted output and secrets are never rendered',()=>{
 const token='secret-do-not-print-database-password';
 const d=safeB00106ReviewFailure({stage:token,cause:token});
 assert.deepEqual(d,{stage:'LOCAL_PREFLIGHT',code:'UNCLASSIFIED_FAIL_CLOSED',releaseDecision:'NO_GO'});
 assert.ok(!JSON.stringify(d).includes(token));
 assert.equal(safeB00106ReviewFailure({stage:'OPENCLAW_REVIEW',cause:token}).code,'UNCLASSIFIED_FAIL_CLOSED');
});
