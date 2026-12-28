import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { classifyFullDevRun, assertFullDevJobPassed, requireFullDevRun } from './verify-hostinger-dev-ci-run.mjs';

const sha = 'a'.repeat(40);
const repo = 'Travelintrips/AI-Task-Hub';
const env = {
  GITHUB_TOKEN: 'test-only-placeholder',
  GITHUB_REPOSITORY: repo,
  GITHUB_REF: 'refs/heads/develop',
  GITHUB_SHA: sha,
};
const correctRun = (changes = {}) => ({
  id: 987, head_sha: sha,
  name: 'AI Task DEV test, typecheck, build',
  app: { slug: 'github-actions' },
  details_url: 'https://github.com/Travelintrips/AI-Task-Hub/actions/runs/51/job/987',
  status: 'completed', conclusion: 'success',
  started_at: '2026-11-14T00:00:00Z', completed_at: '2026-11-14T00:01:00Z',
  ...changes,
});
const reply = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
const goodJob = {
  jobs: [{ name: 'AI Task DEV test, typecheck, build', status: 'completed', conclusion: 'success' }],
};
function stub(runResponse, jobsResponse = goodJob) {
  const calls = [];
  const workflowRun = {
    head_sha: sha, head_branch: 'develop', event: 'push',
    name: 'AI Task DEV Verify', path: '.github/workflows/dev-verify.yml',
    repository: { full_name: repo }, status: 'completed', conclusion: 'success',
  };
  const fetchFn = async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/actions/runs/51/jobs')) return reply(jobsResponse);
    if (url.endsWith('/actions/runs/51')) return reply(workflowRun);
    return reply(runResponse);
  };
  return { calls, fetchFn };
}

test('exact develop push SHA + trusted workflow + full verification job passes', async () => {
  const s = stub({ check_runs: [correctRun()] });
  const result = await requireFullDevRun({ env, fetchFn: s.fetchFn, maxAttempts: 1 });
  assert.equal(result.verifiedRunId, 51);
  assert.equal(result.sha, sha);
  assert.equal(s.calls.length, 3);
  assert.match(s.calls[0].url, /commits\/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\/check-runs/);
  assert.doesNotMatch(s.calls[0].url, /actions\/workflows\//);
  assert.match(s.calls[1].url, /actions\/runs\/51$/);
  assert.match(s.calls[2].url, /actions\/runs\/51\/jobs/);
});

test('rejects incorrect SHA, tenant repository, PR event, wrong workflow or branch', () => {
  for (const variant of [
    { head_sha: 'b'.repeat(40) },
    { app: { slug: 'other-app' } },
    { name: 'Lightweight verify' },
    { details_url: 'https://example.com/not-a-workflow-job' },
  ]) {
    assert.equal(
      classifyFullDevRun({ check_runs: [correctRun(variant)] }, { sha }).kind,
      'wait'
    );
  }
});

test('selects latest exact SHA run and rejects failed re-run', () => {
  const result = classifyFullDevRun({ check_runs: [
    correctRun({ id: 50, completed_at: '2026-11-13T23:00:00Z' }),
    correctRun({ id: 52, conclusion: 'failure', completed_at: '2026-11-14T00:01:00Z' }),
  ] }, { sha });
  assert.equal(result.kind, 'fail');
  assert.equal(result.code, 'DEV_VERIFY_FAILURE');
});

test('requires completed SUCCESS, does not treat skipped/neutral/cancelled as success', () => {
  for (const conclusion of ['failure', 'cancelled', 'skipped', 'neutral', 'timed_out', null]) {
    assert.equal(
      classifyFullDevRun({ check_runs: [correctRun({ conclusion })] }, { sha }).kind,
      'fail'
    );
  }
  assert.equal(
    classifyFullDevRun({ check_runs: [correctRun({ status: 'in_progress', conclusion: null })] }, { sha }).kind,
    'wait'
  );
});

test('requires the linked run to be an exact develop push from the trusted workflow', async () => {
  for (const mismatch of [
    { event: 'workflow_dispatch' },
    { head_branch: 'feature' },
    { head_sha: 'b'.repeat(40) },
    { name: 'Other workflow' },
    { path: '.github/workflows/other.yml' },
    { repository: { full_name: 'Other/Repo' } },
  ]) {
    const s = stub({ check_runs: [correctRun()] });
    const fetchFn = async (url, options) => {
      s.calls.push({url, options});
      if (url.endsWith('/actions/runs/51/jobs')) return reply(goodJob);
      if (url.endsWith('/actions/runs/51')) return reply({
        head_sha: sha, head_branch: 'develop', event: 'push',
        name: 'AI Task DEV Verify', path: '.github/workflows/dev-verify.yml',
        repository: { full_name: repo }, status: 'completed', conclusion: 'success',
        ...mismatch,
      });
      return reply({check_runs:[correctRun()]});
    };
    await assert.rejects(
      requireFullDevRun({env,fetchFn,maxAttempts:1}),
      /DEV_VERIFY_RUN_PROVENANCE_MISMATCH/
    );
  }
});

test('full DEV job must really be complete and successful', () => {
  assert.equal(assertFullDevJobPassed(goodJob), true);
  for (const malformed of [
    { jobs: [] },
    { jobs: [{ name: 'verify', status: 'completed', conclusion: 'success' }] },
    { jobs: [{ ...goodJob.jobs[0], conclusion: 'skipped' }] },
    { jobs: [{ ...goodJob.jobs[0], status: 'in_progress', conclusion: null }] },
    { jobs: [goodJob.jobs[0], goodJob.jobs[0]] },
  ]) {
    assert.throws(() => assertFullDevJobPassed(malformed), /FULL_DEV_VERIFY_JOB_NOT_SUCCESSFUL/);
  }
});

test('fail closed on no exact SHA run after bounded wait', async () => {
  await assert.rejects(
    requireFullDevRun({ env, fetchFn: async () => reply({ check_runs: [] }), maxAttempts: 1 }),
    /DEV_VERIFY_EXACT_SHA_NOT_SUCCESSFUL_BEFORE_TIMEOUT/
  );
});

test('blocks manual deployment on main, wrong repo or missing token before HTTP request', async () => {
  for (const badEnv of [
    { ...env, GITHUB_REF: 'refs/heads/main' },
    { ...env, GITHUB_REPOSITORY: 'Other/Repo' },
    { ...env, GITHUB_SHA: 'not-a-sha' },
    { ...env, GITHUB_TOKEN: '' },
  ]) {
    await assert.rejects(
      requireFullDevRun({ env: badEnv, fetchFn: async () => { throw Error('MUST_NOT_FETCH'); }, maxAttempts: 1 }),
      /DEV_RELEASE_/
    );
  }
});

test('rejects HTTP authorization or API errors without treating them as verification', async () => {
  await assert.rejects(
    requireFullDevRun({ env, fetchFn: async () => reply({}, 403), maxAttempts: 1 }),
    /DEV_VERIFY_API_HTTP_403/
  );
  await assert.rejects(
    requireFullDevRun({
      env,
      fetchFn: async (url) => url.includes('/jobs') ? reply({}, 404) :
        url.endsWith('/actions/runs/51') ? reply({
          head_sha: sha, head_branch: 'develop', event: 'push',
          name: 'AI Task DEV Verify', path: '.github/workflows/dev-verify.yml',
          repository: { full_name: repo }, status: 'completed', conclusion: 'success',
        }) : reply({ check_runs: [correctRun()] }),
      maxAttempts: 1,
    }),
    /DEV_VERIFY_JOBS_API_HTTP_404/
  );
});

test('waits for the real full run rather than trusting earlier lightweight green checks', async () => {
  let count = 0;
  let slept = 0;
  const result = await requireFullDevRun({
    env, maxAttempts: 3,
    fetchFn: async (url) => {
      if (url.includes('/jobs')) return reply(goodJob);
      if (url.endsWith('/actions/runs/51')) return reply({
        head_sha: sha, head_branch: 'develop', event: 'push',
        name: 'AI Task DEV Verify', path: '.github/workflows/dev-verify.yml',
        repository: { full_name: repo }, status: 'completed', conclusion: 'success',
      });
      count++;
      return reply({ check_runs: [correctRun({
        status: count < 3 ? 'in_progress' : 'completed',
        conclusion: count < 3 ? null : 'success',
      })] });
    },
    sleepFn: async () => { slept++; },
  });
  assert.equal(result.verifiedRunId, 51);
  assert.equal(count, 3);
  assert.equal(slept, 2);
});

// The request-only design intentionally removes the first remote git fetch.
// Pin the complete request job, not just a few positive keywords: any new
// command, permission, credential, target, or inherited action must fail.
const requestOnlyContract = "    name: CST-DEV release request (HOLD, no deployment)\n    needs: [verify, dev-ci-release-gate]\n    if: >-\n      needs.verify.result == 'success' &&\n      needs.dev-ci-release-gate.result == 'success' &&\n      github.ref == 'refs/heads/develop' &&\n      github.repository == 'Travelintrips/AI-Task-Hub' &&\n      ((github.event_name == 'workflow_dispatch' && inputs.target == 'development') ||\n       (github.event_name == 'push' && vars.HOSTINGER_AUTO_DEPLOY == 'true'))\n    runs-on: ubuntu-latest\n    timeout-minutes: 2\n    environment: development\n    permissions: {}\n    steps:\n      - name: Record non-authorizing exact-SHA release request\n        env:\n          EXPECTED_SHA: ${{ github.sha }}\n        run: |\n          set -euo pipefail\n          [[ \"$EXPECTED_SHA\" =~ ^[0-9a-f]{40}$ ]] || { echo \"::error::Invalid expected DEV release SHA\"; exit 1; }\n          printf '%s\\n' \"CST_DEV_RELEASE_REQUEST_ONLY: $EXPECTED_SHA\"\n          printf '%s\\n' \"No deployment, SSH authentication, manifest provisioning, claim, execution or ACK authority.\"\n          printf '%s\\n' \"Independent Owner decision, custodian and official host planner remain required.\"\n          {\n            printf '## CST-DEV release request only (HOLD)\\n\\n'\n            printf 'Exact merge SHA: `%s`\\n\\n' \"$EXPECTED_SHA\"\n            printf '%s\\n' 'CI gate passed. No deployment or authorization was performed.'\n            printf '%s\\n' 'Do not treat this job as runtime health or recovery evidence.'\n          } >> \"$GITHUB_STEP_SUMMARY\"";

function assertRequestOnlyWorkflow(workflow) {
  const jobs = workflow.split('\njobs:\n')[1];
  assert.ok(jobs, 'missing jobs');
  assert.deepEqual([...jobs.matchAll(/^  ([a-z][a-z0-9-]*):$/gm)].map(m=>m[1]),
    ['verify','deploy-production','dev-ci-release-gate','request-development-release','test-development-connectivity'],
    'unexpected job or legacy root deployment');
  const request = jobs.split('  request-development-release:\n')[1]
    .split('\n  # Manual transport diagnostic')[0].trimEnd();
  assert.equal(request, requestOnlyContract, 'request-only boundary changed');
  const gate = jobs.split('  dev-ci-release-gate:\n')[1].split('\n  # CI is an evidence producer')[0];
  assert.match(gate, /permissions:\n      contents: read\n      actions: read/);
  assert.match(gate, /node scripts\/dev\/verify-hostinger-dev-ci-run\.mjs/);
  assert.match(gate, /node --test scripts\/dev\/verify-hostinger-dev-ci-run\.test\.mjs/);
  assert.match(gate, /bash scripts\/dev\/test-hostinger-dev-sha-pin-isolated\.sh/);
  const production = jobs.split('  deploy-production:\n')[1].split('\n  dev-ci-release-gate:\n')[0];
  assert.doesNotMatch(production, /EXPECTED_SHA|AI_TASK_DEV_EXPECTED_SHA|dev-ci-release-gate/);
}

test('Hostinger DEV request is exact-SHA and inert; old remote root deploy must be absent', async () => {
  const workflow = await readFile(
    new URL('../../.github/workflows/hostinger-deploy.yml', import.meta.url), 'utf8'
  );
  assertRequestOnlyWorkflow(workflow);
  // Synthetic mutations prove the contract refuses a regression, not merely
  // accepts the new name. No remote commands or credentials are used.
  for (const mutated of [
    workflow.replace('  request-development-release:', '  deploy-development:'),
    workflow.replace('permissions: {}', 'permissions: { id-token: write }'),
    workflow.replace("github.ref == 'refs/heads/develop'", "github.ref == 'refs/heads/main'"),
    workflow.replace('needs: [verify, dev-ci-release-gate]', 'needs: [verify]'),
    workflow.replace('EXPECTED_SHA: ${{ github.sha }}', 'EXPECTED_SHA: caller-input'),
    workflow.replace('          set -euo pipefail\n          [[ "$EXPECTED_SHA"', '          set -euo pipefail\n          ssh root@invalid.example\n          [[ "$EXPECTED_SHA"'),
    workflow + '\n  unexpected-release:\n    runs-on: ubuntu-latest\n',
  ]) {
    assert.notEqual(mutated, workflow, 'fixture did not change the workflow');
    assert.throws(()=>assertRequestOnlyWorkflow(mutated));
  }
});

test('Official custodian DEV deployment must preserve exact SHA and reject dirty checkout', async () => {
  const deploy = await readFile(
    new URL('../../deploy/hostinger/deploy.sh', import.meta.url), 'utf8'
  );
  assert.match(deploy, /DEV_RELEASE_DIRTY_WORKTREE_BLOCKED/);
  const directGuardIndex = deploy.indexOf('git status --porcelain=v1 --untracked-files=all');
  const directCheckoutIndex = deploy.indexOf('git checkout -B "$BRANCH" "origin/$BRANCH"');
  const directResetIndex = deploy.indexOf('git reset --hard "origin/$BRANCH"');
  assert.ok(
    directGuardIndex !== -1 && directGuardIndex < directCheckoutIndex &&
      directCheckoutIndex < directResetIndex,
    'direct DEV deployment must refuse dirty checkout before destructive checkout/reset'
  );
  assert.match(deploy, /DEV_RELEASE_EXPECTED_SHA_REQUIRED/);
  assert.match(deploy, /AI_TASK_DEV_EXPECTED_SHA:-/);
  assert.match(deploy, /DEV_RELEASE_SHA_CHANGED_DURING_DEPLOY/);
  assert.match(deploy, /DEV_RELEASE_HEAD_MISMATCH_AFTER_CHECKOUT/);
});
