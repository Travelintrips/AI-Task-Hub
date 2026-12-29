import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectDiagnosticFile } from './b00106-generation3-local-diagnostic.mjs';

const NOW = Date.parse('2026-12-22T12:00:00Z');
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'custody-diag-empty-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = Array.from({ length: 4 }, (_, i) => {
    const name = 'sample-' + i + '.txt';
    const bytes = 'synthetic sample ' + i;
    writeFileSync(join(root, name), bytes);
    return { name, expectedSha256: createHash('sha256').update(bytes).digest('hex') };
  });
  const manifest = {
    format: 'generation3-local-diagnostic-input-v1',
    observedAtUtc: new Date(NOW - 1000).toISOString(),
    files,
    reportedChecks: { aclRestricted: true, sourceUnchanged: true, qaFilesAbsent: true,
      relatedProcesses: 0, relatedServices: 0, relatedTasks: 0 }
  };
  const input = join(root, 'input.json');
  const run = () => {
    writeFileSync(input, JSON.stringify(manifest));
    return inspectDiagnosticFile(input, NOW);
  };
  return { root, manifest, run };
}

test('matching fixture remains diagnostic only', t => {
  const { run } = fixture(t);
  const report = run();
  assert.equal(report.diagnosticStatus, 'CHECKS_MATCH');
  assert.equal(report.matchedFiles, 4);
  assert.equal(report.reportType, 'LOCAL_DIAGNOSTIC_ONLY');
  assert.match(report.limitations, /not custody acceptance/);
  for (const key of ['kind', 'grantsClaim', 'grantsExecution', 'grantsAck', 'releaseDecision', 'consent']) {
    assert.equal(Object.hasOwn(report, key), false);
  }
});
test('stale timestamp rejected', t => {
  const { manifest, run } = fixture(t);
  manifest.observedAtUtc = new Date(NOW - 16 * 60 * 1000).toISOString();
  assert.ok(run().findings.includes('TIME_INVALID_OR_STALE'));
});
test('future timestamp rejected', t => {
  const { manifest, run } = fixture(t);
  manifest.observedAtUtc = new Date(NOW + 1000).toISOString();
  assert.notEqual(run().diagnosticStatus, 'CHECKS_MATCH');
});
test('changed bytes rejected', t => {
  const { root, manifest, run } = fixture(t);
  writeFileSync(join(root, manifest.files[0].name), 'changed fixture');
  assert.ok(run().findings.includes('HASH_MISMATCH'));
});
test('duplicate filename rejected', t => {
  const { manifest, run } = fixture(t);
  manifest.files[1] = manifest.files[0];
  assert.ok(run().findings.includes('FILE_LIST_INVALID'));
});
test('path traversal rejected', t => {
  const { manifest, run } = fixture(t);
  manifest.files[0].name = '../sample-0.txt';
  assert.ok(run().findings.includes('FILE_LIST_INVALID'));
});
test('additional authorization fields rejected', t => {
  const { manifest, run } = fixture(t);
  manifest.grantsExecution = true;
  assert.ok(run().findings.includes('INPUT_UNREADABLE_OR_INVALID'));
});
test('missing reported check rejected', t => {
  const { manifest, run } = fixture(t);
  delete manifest.reportedChecks.aclRestricted;
  assert.ok(run().findings.includes('REPORTED_CHECKS_INCOMPLETE'));
});
test('symlink rejected', { skip: process.platform === 'win32' }, t => {
  const { root, manifest, run } = fixture(t);
  const target = join(root, manifest.files[0].name);
  rmSync(target);
  symlinkSync(join(root, manifest.files[1].name), target);
  assert.ok(run().findings.includes('FILE_UNREADABLE_OR_NOT_ALLOWED'));
});
