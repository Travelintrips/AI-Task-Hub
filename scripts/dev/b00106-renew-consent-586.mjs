#!/usr/bin/env node
// Run from a reviewed tools checkout. stdout is the sole file for a fresh
// consent-only PR based directly on the unchanged #586 merge, never this branch.
// Run without arguments when a replacement is needed. No approval or dispatch.
import {execFileSync} from 'node:child_process';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3ContinuationRenewalStatement} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';

const release = Object.freeze({
  prNumber: 586,
  candidateSha: 'c7848d4cff46b1d38d4821f1c42c248304f64cbb',
  mergeSha: '155d683503706e147cd6f927f48aa83e31e8b062',
  baseSha: 'cb64cb053b516cc3a4b0065386e264f07401a77b'
});
if (process.argv.length !== 2) throw Error('NO_ARGUMENTS_ALLOWED');
const tip = execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/develop'],
  {encoding:'utf8',timeout:15000,stdio:['ignore','pipe','ignore']}).trim();
if (tip !== release.mergeSha+'\trefs/heads/develop') throw Error('REVIEW_NEW_RELEASE');
const deadline = new Date(Date.now()+4*60*60*1000).toISOString();
const statement = generation3ContinuationRenewalStatement({release,deadline});
if (statement.environment !== 'CST-DEV' || statement.maxAdditionalReservations !== 0 ||
    statement.maxNoEffectContinuations !== 1 || statement.globalWorkers !== false ||
    statement.productionChanges !== false || statement.transportRecovery?.maxRecoveryTransportAttempts !== 1)
  throw Error('SCOPE_CHANGED');
process.stdout.write(canonicalJson(statement)+'\n');
