// Real disposable PostgreSQL regression for the socket-only initdb server race.
// No application, hosted database, production credential or native model is used.
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';
import {postgresTcpArgs,waitForPostgresTcp,parseDockerLoopbackPublishedPort} from './postgres-tcp-fixture.mjs';

const run = (...args) => execFileSync('docker', args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000,
});

test('socket-only initdb readiness cannot release the TCP barrier before final startup', {timeout: 45000}, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'postgres-tcp-init-'));
  const name = 'postgres-tcp-init-fixture-' + process.pid;
  const script = join(directory, '00-hold-initialization.sh');
  writeFileSync(script, [
    '#!/bin/sh',
    'set -eu',
    'touch /tmp/fixture-initialization-held',
    'for attempt in $(seq 1 300); do',
    '  if [ -f /tmp/fixture-release-initialization ]; then exit 0; fi',
    '  sleep 0.1',
    'done',
    'echo "Fixture initialization release timed out" >&2',
    'exit 1',
    '',
  ].join('\n'), {mode: 0o755});
  try {
    run('image', 'inspect', 'postgres:16-alpine', '--format', '{{.Id}}');
    run('run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust',
      '--mount', `type=bind,source=${script},target=/docker-entrypoint-initdb.d/00-hold-initialization.sh,readonly`, 'postgres:16-alpine');
    let held = false;
    const deadline = performance.now() + 15000;
    while (performance.now() < deadline) {
      try { run('exec', name, 'test', '-f', '/tmp/fixture-initialization-held'); held = true; break; }
      catch (error) { if (error.status !== 1) throw error; }
      await delay(100);
    }
    assert.ok(held, 'Disposable PostgreSQL did not reach its initialization barrier');
    assert.equal(run('exec', name, 'psql', '-X', '-U', 'postgres', '-At', '-c', 'SELECT 1').trim(), '1',
      'The temporary server must actually answer a Unix socket query');
    await assert.rejects(waitForPostgresTcp(name, {timeoutMs: 500, intervalMs: 50}),
      {code: 'POSTGRES_TCP_STARTUP_TIMEOUT'}, 'The temporary socket server must not satisfy TCP readiness');
    run('exec', name, 'touch', '/tmp/fixture-release-initialization');
    await waitForPostgresTcp(name);
    assert.equal(run(...postgresTcpArgs(name, '-At', '-c', 'SELECT 1')).trim(), '1');
  } finally {
    try { run('rm', '-f', name); } catch {}
    rmSync(directory, {recursive: true, force: true});
  }
});

test('unexpected query failures fail immediately rather than being retried as startup', async () => {
  const failure = Object.assign(new Error('fixture query failed'), {stderr: 'ERROR: syntax error', status: 2});
  let calls = 0;
  await assert.rejects(waitForPostgresTcp('unused-synthetic-fixture', {
    exec() { calls++; throw failure; },
  }), error => error === failure);
  assert.equal(calls, 1);
});

test('Docker-assigned disposable PostgreSQL loopback port is parsed exactly',()=>{
 const parse=parseDockerLoopbackPublishedPort;
 assert.equal(parse('127.0.0.1:38509\n'),38509);
 assert.equal(parse('127.0.0.1:5432'),5432);
 for(const output of ['', '0.0.0.0:38509', '192.168.1.1:38509',
   ':::38509', '[::1]:38509', '127.0.0.1:0', '127.0.0.1:65536',
   '127.0.0.1:38509\n127.0.0.1:38510',
   '127.0.0.1:38509;echo unsafe']) {
   assert.throws(()=>parse(output),/DISPOSABLE_PG_PUBLISHED_PORT_/);
 }
});
