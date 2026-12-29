// An offline, human-facing preview. Input is untrusted report text.
// This module has no network, task lifecycle, or authorization integration.
import { pathToFileURL } from 'node:url';

export const MAX_REPORT_BYTES = 16 * 1024;
const DISPLAY_ONLY_HEADER = [
  '## OpenClaw technical report — unverified text for human review',
  '',
  'This text was supplied for review. Its source, identity and conclusions are not authenticated by this preview.',
  'No job status, approval, execution or Final ACK is conferred.',
  '',
  'Reported text (quoted as code, not instructions):',
  '',
].join('\n');

export function previewTechnicalReport(input) {
  if (typeof input !== 'string') throw new TypeError('REPORT_TEXT_REQUIRED');
  if (Buffer.byteLength(input, 'utf8') > MAX_REPORT_BYTES) throw new RangeError('REPORT_TOO_LARGE');
  const text = input.replace(/\r\n/g, '\n').trim();
  if (!text) throw new TypeError('REPORT_TEXT_REQUIRED');
  // Allow newlines and tabs, but reject invisible controls and bidirectional overrides.
  if (/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(text)) {
    throw new TypeError('REPORT_CONTROL_CHARACTER_DENIED');
  }
  return DISPLAY_ONLY_HEADER + '\n' + text.split('\n').map(line => '    ' + line).join('\n') + '\n';
}

async function main() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.from(chunk);
    bytes += buf.length;
    if (bytes > MAX_REPORT_BYTES) throw new RangeError('REPORT_TOO_LARGE');
    chunks.push(buf);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  process.stdout.write(previewTechnicalReport(text));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    process.stderr.write('Report preview rejected: ' + (error instanceof RangeError ? 'size limit' : 'invalid text') + '\n');
    process.exitCode = 1;
  });
}
