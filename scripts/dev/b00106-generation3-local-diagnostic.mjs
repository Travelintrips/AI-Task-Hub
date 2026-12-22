#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_MANIFEST = 64 * 1024;
const MAX_FILE = 1024 * 1024;
const MAX_AGE = 15 * 60 * 1000;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => isObject(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const safeName = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(name) &&
  name !== '.' && name !== '..';
const sha256 = /^[a-f0-9]{64}$/i;

function readSmallRegularFile(path, maxSize) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > maxSize) throw new Error('FILE_NOT_ALLOWED');
  const data = readFileSync(path);
  if (data.length > maxSize) throw new Error('FILE_TOO_LARGE');
  return data;
}

// This input format is intentionally not a runtime custody, consent or ledger format.
// Reported OS checks are claims from the supplied document, not authenticated observations.
export function inspectDiagnosticFile(manifestPath, now = Date.now()) {
  const problems = new Set();
  let matchedFiles = 0;
  let reportedChecksMatch = false;
  try {
    const manifest = JSON.parse(readSmallRegularFile(manifestPath, MAX_MANIFEST).toString('utf8'));
    if (!exactKeys(manifest, ['format', 'observedAtUtc', 'files', 'reportedChecks']) ||
        manifest.format !== 'generation3-local-diagnostic-input-v1') throw new Error('INPUT_FORMAT');
    const observed = Date.parse(manifest.observedAtUtc);
    if (typeof manifest.observedAtUtc !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(manifest.observedAtUtc) ||
        !Number.isFinite(observed) || observed > now || now - observed > MAX_AGE) problems.add('TIME_INVALID_OR_STALE');
    const base = realpathSync(dirname(manifestPath));
    const names = new Set();
    if (!Array.isArray(manifest.files) || manifest.files.length !== 4) {
      problems.add('FILE_LIST_INVALID');
    } else {
      for (const item of manifest.files) {
        if (!exactKeys(item, ['name', 'expectedSha256']) ||
            !safeName(item.name) || typeof item.expectedSha256 !== 'string' ||
            !sha256.test(item.expectedSha256) || names.has(item.name) ||
            item.name === basename(manifestPath)) {
          problems.add('FILE_LIST_INVALID');
          continue;
        }
        names.add(item.name);
        try {
          const path = join(base, item.name);
          const bytes = readSmallRegularFile(path, MAX_FILE);
          const hash = createHash('sha256').update(bytes).digest('hex');
          if (hash === item.expectedSha256.toLowerCase()) matchedFiles++;
          else problems.add('HASH_MISMATCH');
        } catch {
          problems.add('FILE_UNREADABLE_OR_NOT_ALLOWED');
        }
      }
    }
    const checks = manifest.reportedChecks;
    reportedChecksMatch = exactKeys(checks, ['aclRestricted', 'sourceUnchanged', 'qaFilesAbsent',
      'relatedProcesses', 'relatedServices', 'relatedTasks']) &&
      checks.aclRestricted === true && checks.sourceUnchanged === true &&
      checks.qaFilesAbsent === true && checks.relatedProcesses === 0 &&
      checks.relatedServices === 0 && checks.relatedTasks === 0;
    if (!reportedChecksMatch) problems.add('REPORTED_CHECKS_INCOMPLETE');
  } catch {
    problems.add('INPUT_UNREADABLE_OR_INVALID');
  }
  return {
    reportType: 'LOCAL_DIAGNOSTIC_ONLY',
    diagnosticStatus: problems.size === 0 && matchedFiles === 4 ? 'CHECKS_MATCH' : 'CHECKS_INCOMPLETE',
    matchedFiles,
    expectedFiles: 4,
    reportedChecksMatch,
    findings: [...problems],
    limitations: 'Reported OS checks and timestamps are not authenticated. This is not custody acceptance, consent, or execution authority.'
  };
}

export function main(args) {
  if (args.length !== 1) {
    process.stderr.write('Usage: node b00106-generation3-local-diagnostic.mjs <diagnostic-input.json>\n');
    return 2;
  }
  const report = inspectDiagnosticFile(args[0]);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  return report.diagnosticStatus === 'CHECKS_MATCH' ? 0 : 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
