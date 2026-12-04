// Disposable Docker fixture only. The entrypoint's temporary initialization
// server listens on a Unix socket; only its final server accepts loopback TCP.
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {setTimeout as delay} from 'node:timers/promises';

export function postgresTcpArgs(container, ...args) {
  return ['exec', '-e', 'PGCONNECT_TIMEOUT=1', container, 'psql', '-X', '-w',
    '-h', '127.0.0.1', '-p', '5432', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', ...args];
}

export async function waitForPostgresTcp(container, {timeoutMs=15000, intervalMs=150, exec=execFileSync}={}) {
  const deadline = performance.now() + timeoutMs;
  let lastError;
  while (performance.now() < deadline) {
    try {
      const result = exec('docker', postgresTcpArgs(container, '-At', '-c', 'SELECT 1'), {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
        timeout: Math.max(1, Math.min(2000, Math.ceil(deadline - performance.now()))),
      });
      if (result.trim() !== '1') throw new Error('Unexpected PostgreSQL TCP readiness result');
      return;
    } catch (error) {
      if (error.code !== 'ETIMEDOUT' && !/connection to server|could not connect|starting up|server closed the connection/i.test(String(error.stderr))) throw error;
      lastError = error;
    }
    const remaining = deadline - performance.now();
    if (remaining > 0) await delay(Math.min(intervalMs, remaining));
  }
  const error = new Error(`PostgreSQL final TCP server was not ready within ${timeoutMs}ms`, {cause: lastError});
  error.code = 'POSTGRES_TCP_STARTUP_TIMEOUT';
  throw error;
}

// Parse the port assigned by Docker itself, not a random application guess.
// Docker -p 127.0.0.1::5432 atomically allocates the localhost host port.
// The output MUST identify precisely one IPv4 loopback mapping.
export function parseDockerLoopbackPublishedPort(output) {
  if (typeof output !== 'string') throw Error('DISPOSABLE_PG_PUBLISHED_PORT_MISSING');
  const match=/^127\.0\.0\.1:([0-9]{1,5})\s*$/.exec(output);
  if (!match) throw Error('DISPOSABLE_PG_PUBLISHED_PORT_NOT_LOOPBACK');
  const port=Number(match[1]);
  if (!Number.isInteger(port)||port<1||port>65535)
    throw Error('DISPOSABLE_PG_PUBLISHED_PORT_OUT_OF_RANGE');
  return port;
}
