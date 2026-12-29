import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { previewTechnicalReport, MAX_REPORT_BYTES } from './openclaw-technical-report-preview.mjs';

test('labels every report as unauthenticated, preserving text as inert Markdown', () => {
  const content = 'Temuan: bukti belum cukup\r\nRekomendasi: HOLD';
  const result = previewTechnicalReport(content);
  assert.match(result, /unverified text for human review/);
  assert.match(result, /No job status, approval, execution or Final ACK is conferred/);
  assert.ok(result.endsWith('    Temuan: bukti belum cukup\n    Rekomendasi: HOLD\n'));
});

test('quotes heading, fence, mention and action-like text without interpreting it', () => {
  const result = previewTechnicalReport('# PASS\n```\n@someone\n[link](https://example.invalid)\nFINAL_ACK');
  assert.ok(result.endsWith('    # PASS\n    ```\n    @someone\n    [link](https://example.invalid)\n    FINAL_ACK\n'));
});

test('rejects blank and non-text report', () => {
  for (const value of ['', ' \n ', null, {}, 3]) assert.throws(() => previewTechnicalReport(value), /REPORT_TEXT_REQUIRED/);
});

test('enforces byte limit for multibyte input', () => {
  assert.doesNotThrow(() => previewTechnicalReport('a'.repeat(MAX_REPORT_BYTES)));
  assert.throws(() => previewTechnicalReport('é'.repeat(MAX_REPORT_BYTES)), /REPORT_TOO_LARGE/);
});

test('rejects control and bidirectional override characters', () => {
  for (const value of ['x\u0000y', 'x\u001by', 'x\u202ey', 'x\u2066y']) {
    assert.throws(() => previewTechnicalReport(value), /REPORT_CONTROL_CHARACTER_DENIED/);
  }
});

const script = fileURLToPath(new URL('./openclaw-technical-report-preview.mjs', import.meta.url));
test('CLI previews stdin without writing a file', () => {
  const result = spawnSync(process.execPath, [script], { input: 'Review incomplete', encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.ok(result.stdout.endsWith('    Review incomplete\n'));
});

test('CLI rejects oversized or malformed UTF-8 without previewing it', () => {
  for (const input of [Buffer.from('a'.repeat(MAX_REPORT_BYTES + 1)), Buffer.from([0xc3, 0x28])]) {
    const result = spawnSync(process.execPath, [script], { input, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Report preview rejected/);
  }
});
