import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('host inventory producer rejects unsafe inputs and never authorizes cleanup', () => {
  const result = spawnSync('python3', ['-I', '-B', 'scripts/vps-storage/inventory-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('host publication is atomic, protected and uses only dedicated GitHub read credentials', () => {
  const result = spawnSync('python3', ['-I', '-B', 'scripts/vps-storage/host-publisher-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('route is Super Admin and DEV-only, with explicit disabled-by-default flag', () => {
  const route = readFileSync('artifacts/api-server/src/routes/vps-storage.ts', 'utf8');
  assert.match(route, /requireAuth, requireRole\("super_admin"\)/);
  assert.match(route, /NODE_ENV !== "development"/);
  assert.match(route, /APP_ENV !== "development"/);
  assert.match(route, /VPS_STORAGE_INVENTORY_READONLY_ENABLED !== "true"/);
  assert.match(route, /VPS_STORAGE_OWNER_WORKTREE_EXECUTOR_ENABLED !== "true"/);
  const mutatingRoutes = [...route.matchAll(/router\.(post|put|patch|delete)\(\s*["\x27]([^"\x27]+)["\x27]/gi)].map(match => ({ method: match[1].toLowerCase(), path: match[2] }));
  assert.deepEqual(mutatingRoutes, [{ method: "post", path: "/system/vps-storage/owner-approval" }]);
  assert.match(route, /resourceOperations: hostExecution\.resourceOperations/);
  assert.match(route, /deletionEnabled: true/);
  assert.match(route, /audit-pr912-635fc985/);
  assert.match(route, /executeVpsStorageOwnerWorktreeRemoval/);
  assert.doesNotMatch(route, /docker\s*\.\s*(remove|prune)|child_process|spawn\(|execFile\(/i);
  assert.match(route, /GetVpsStorageInventoryResponse\.parse\(/);
  assert.match(route, /resourceFingerprint/);
});

test('frontend uses current auth provider token and requires the exact one-item pilot before Owner deletion', () => {
  const page = readFileSync('artifacts/ai-task-center/src/pages/vps-storage.tsx', 'utf8');
  assert.match(page, /useGetVpsStorageInventory\(/);
  const frontendRequests = [...page.matchAll(/fetch\(\s*[`"\x27]([^`"\x27]+)/g)].map(match => match[1]);
  assert.deepEqual(frontendRequests, ["/api/system/vps-storage/owner-approval"]);
  assert.match(page, /Konfirmasi Owner & Hapus/);
  assert.match(page, /pilotSelected/);
  assert.match(page, /audit-pr912-635fc985/);
  assert.doesNotMatch(page, /owner-approval-payload|sign-permit|signed-envelope|approvalFile|signingCommand/);
  assert.match(page, /resourceFingerprint/);
  assert.match(page, /inventoryGeneratedAt/);
  assert.doesNotMatch(page, /type Inventory/);
  assert.match(page, /isVpsStorageDevHost\(/);
  assert.match(page, /<button disabled/);
  assert.match(page, /Fingerprint belum tersedia/);
  assert.match(page, /resourceFingerprint/);
  const layout = readFileSync('artifacts/ai-task-center/src/components/layout/app-layout.tsx', 'utf8');
  const app = readFileSync('artifacts/ai-task-center/src/App.tsx', 'utf8');
  assert.match(layout, /super_admin" && isVpsStorageDevHost\(/);
  assert.match(app, /isVpsStorageDevHost\(\) \? <VpsStoragePage/);
  const spec = readFileSync('lib/api-spec/openapi.yaml', 'utf8');
  const client = readFileSync('lib/api-client-react/src/generated/api.ts', 'utf8');
  assert.match(spec, /operationId: getVpsStorageInventory/);
  assert.match(client, /export function useGetVpsStorageInventory/);
  const generator = JSON.parse(readFileSync('lib/api-spec/package.json', 'utf8'));
  assert.equal(generator.devDependencies.orval, '8.9.1',
    'do not silently regenerate existing API with a behavior-changing tool version');
  assert.doesNotMatch(client, /const withQueryKey =/);
  assert.match(client, /enabled: !!\(id\)/);
  assert.match(client, /return \{ \.\.\.query, queryKey: queryOptions\.queryKey \};/);

});

test('inventory rejects stale, future and invalid timestamps; all items protected', () => {
  const route = readFileSync('artifacts/api-server/src/routes/vps-storage.ts', 'utf8');
  const start = route.indexOf('if (inventory.readOnly');
  const end = route.indexOf('const categories = inventory.categories.map', start);
  assert.ok(start >= 0 && end > start);
  const check = new Function('inventory', route.slice(start, end));
  const now = Date.now();
  for (const [delta, ok] of [[0,true],[-7200000,true],[-10801000,false],[301000,false]]) {
    const input = {readOnly:true, generatedAt:new Date(now+delta).toISOString(), categories:[]};
    if (ok) assert.doesNotThrow(() => check(input));
    else assert.throws(() => check(input));
  }
  assert.throws(() => check({readOnly:true,generatedAt:'invalid',categories:[]}));
  assert.match(route, /protected: true,/);
  assert.doesNotMatch(route, /protected: value\.protected/);
});

test('manual deletion is limited to one merged clean DEV Git worktree and never a generic cleanup', () => {
  const route = readFileSync('artifacts/api-server/src/routes/vps-storage.ts', 'utf8');
  const page = readFileSync('artifacts/ai-task-center/src/pages/vps-storage.tsx', 'utf8');
  const guardrails = readFileSync('docs/ops/vps-storage-manual-deletion-guardrails.md', 'utf8');
  assert.deepEqual([...route.matchAll(/router\.(post|put|patch|delete)\(\s*["\x27]([^"\x27]+)["\x27]/gi)].map(match => ({ method: match[1].toLowerCase(), path: match[2] })), [{ method: "post", path: "/system/vps-storage/owner-approval" }]);
  const executor = readFileSync('scripts/vps-storage/owner-host-executor.py', 'utf8');
  assert.match(route, /resourceOperations: hostExecution\.resourceOperations/);
  assert.match(route, /deletionEnabled: true/);
  assert.match(page, /Konfirmasi Owner & Hapus/);
  assert.match(executor, /git.*worktree.*remove/);
  assert.match(executor, /merge-base.*--is-ancestor/);
  assert.match(executor, /O_EXCL/);
  assert.match(executor, /\.intent\.json/);
  assert.match(executor, /\.complete\.json/);
  assert.match(executor, /\.failed\.json/);
  assert.match(executor, /branchPreserved/);
  assert.doesNotMatch(executor, /--force|docker image rm|docker rmi|docker system prune|shutil\.rmtree/);
  assert.match(guardrails, /one-use permit/);
  assert.match(guardrails, /active release/);
  assert.match(guardrails, /completion\/failure receipts/);
  assert.match(guardrails, /No Docker image/);
});

test('host eligibility preview is strictly read-only and fail-closed', () => {
  const result = spawnSync('python3', ['-I', '-B', 'scripts/vps-storage/eligibility-preview-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const source = readFileSync('scripts/vps-storage/eligibility-preview.py', 'utf8');
  assert.match(source, /eligibleCount/);
  assert.match(source, /destructiveOperations/);
  assert.match(source, /docker.*ps/);
  assert.match(source, /docker.*inspect/);
  for (const forbidden of ['docker image rm', 'docker rmi', 'docker system prune', 'shutil.rmtree', 'os.remove(']) {
    assert.equal(source.includes(forbidden), false, `unexpected destructive primitive: ${forbidden}`);
  }
});

test('preview accepts distinct protected modes for inventory and audit inputs', () => {
  const source = readFileSync('scripts/vps-storage/eligibility-preview.py', 'utf8');
  assert.match(source, /expected_modes = \{args\.inventory: 0o640, args\.audit: 0o600\}/);
  assert.match(source, /st\.st_nlink != 1/);
  assert.match(source, /stat\.S_IMODE\(st\.st_mode\) != expected_mode/);
});

test('synthetic deletion harness validates permits without touching host resources', () => {
  const result = spawnSync('python3', ['-I', '-B', 'scripts/vps-storage/synthetic-delete-harness-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const source = readFileSync('scripts/vps-storage/synthetic-delete-harness.py', 'utf8');
  assert.match(source, /SyntheticStore/);
  assert.match(source, /SyntheticPermitExecutor/);
  assert.match(source, /temporary root|self\.root/);
  for (const forbidden of ['docker image rm', 'docker rmi', 'docker system prune', 'subprocess.', 'os.system(']) {
    assert.equal(source.includes(forbidden), false, `unexpected host execution primitive: ${forbidden}`);
  }
});

test('Ed25519 permit verifier enforces exact signed claims and replay guard', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/permit-verifier.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/permit-verifier.mjs', 'utf8');
  assert.match(source, /createPublicKey/);
  assert.match(source, /verifySignature/);
  assert.match(source, /durable nonce ledger required/);
  assert.doesNotMatch(source, /child_process|docker image rm|docker rmi|unlinkSync|rmdirSync/);
});

test('durable nonce ledger is atomic and rollback-safe', () => {
  const result = spawnSync('node', ['--test', 'artifacts/api-server/src/lib/vps-storage-nonce-ledger.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const migration = readFileSync('artifacts/api-server/migrations/20261227_vps_storage_deletion_nonce_ledger.sql', 'utf8');
  assert.match(migration, /nonce uuid PRIMARY KEY/);
  assert.match(migration, /permit_id uuid NOT NULL UNIQUE/);
  assert.match(migration, /FORCE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL/);
});

test('verified permit composition consumes durable nonce only after successful signature checks', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/verified-permit-consumption.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/verified-permit-consumption.mjs', 'utf8');
  assert.match(source, /verifyDeletionPermit/);
  assert.match(source, /consumeNonce\(claims\)/);
  assert.match(source, /permit nonce already consumed/);
  assert.doesNotMatch(source, /docker image rm|docker rmi|unlinkSync|rmdirSync|child_process/);
});

test('host socket preflight is status-only and fail-closed without external authority', () => {
  const result = spawnSync('python3', ['-I', '-B', 'scripts/vps-storage/host-socket-preflight-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/host-socket-preflight.py', 'utf8');
  assert.match(source, /SO_PEERCRED/);
  assert.match(source, /AUTHORITY_NOT_PROVISIONED/);
  assert.match(source, /REQUEST_TOO_LARGE/);
  for (const forbidden of ['docker image rm', 'docker rmi', 'subprocess.', 'os.system(', 'unlink(', 'rmdir(']) {
    assert.equal(source.includes(forbidden), false, `unexpected host mutation primitive: ${forbidden}`);
  }
});

test('Owner-local Ed25519 signer keeps private key local and enforces key custody', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/owner-sign-permit.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/owner-sign-permit.mjs', 'utf8');
  assert.match(source, /O_NOFOLLOW/);
  assert.match(source, /mode 0600/);
  assert.match(source, /asymmetricKeyType !== "ed25519"/);
  assert.doesNotMatch(source, /fetch\(|https?:\/\/|process\.env\.[A-Z_]*PRIVATE_KEY/);
});

test('VPS Storage root-owned trust config validates scope, key type and fingerprint', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/trust-config.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/trust-config.mjs', 'utf8');
  assert.match(source, /expectedUid = 0/);
  assert.match(source, /mode 0750/);
  assert.match(source, /mode 0400/);
  assert.match(source, /fingerprint mismatch/);
  assert.match(source, /CST-DEV/);
  assert.doesNotMatch(source, /privateKey|createPrivateKey|unlink\(|rmdir\(/);
});

test('Owner trust config is bound to Ed25519 permit verification and durable nonce consumer', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/owner-permit-verifier.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/owner-permit-verifier.mjs', 'utf8');
  assert.match(source, /trusted-keys\.json/);
  assert.match(source, /consumeNonce/);
  assert.match(source, /expectedPreviewDigest/);
  assert.match(source, /expectedResourceFingerprint/);
  assert.doesNotMatch(source, /docker\.remove|unlink\(|rmdir\(|exec\(/);
});

test('synthetic receipt simulator records no-op intent/completion only', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/synthetic-receipts.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/synthetic-receipts.mjs', 'utf8');
  assert.match(source, /NO_RESOURCE_OPERATION/);
  assert.match(source, /SIMULATION_ONLY/);
  assert.match(source, /handle\.sync\(\)/);
  assert.doesNotMatch(source, /docker\s*\.\s*(remove|prune)|child_process|spawn\(|execFile\(|unlink\(|rmdir\(|rmSync/);
});

test('Owner permit end-to-end reaches no-op receipt simulator only', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/owner-e2e-noop.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/owner-e2e-noop.test.mjs', 'utf8');
  assert.match(source, /recordSyntheticPermitSimulation/);
  assert.match(source, /operationCount,0/);
  assert.match(source, /NO_RESOURCE_OPERATION/);
  assert.doesNotMatch(source, /docker\s*\.\s*(remove|prune)|child_process|spawn\(|execFile\(/);
});

test('host socket protocol accepts status-only requests and rejects mutation requests', () => {
  const result = spawnSync('python3', ['scripts/vps-storage/host-status-protocol-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/host-status-protocol.py', 'utf8');
  assert.match(source, /EXPECTED_REQUEST = {"op": "status", "protocol": 1}/);
  assert.match(source, /MAX_REQUEST_BYTES = 1024/);
  assert.match(source, /destructiveOperations/);
  assert.doesNotMatch(source, /docker\.remove|subprocess|Popen|os\.unlink|Path\([^)]*\)\.unlink/);
});

test('Unix host socket server is status-only and uses SO_PEERCRED', () => {
  const result = spawnSync('python3', ['scripts/vps-storage/host-status-server-test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/host-status-server.py', 'utf8');
  assert.match(source, /SO_PEERCRED/);
  assert.match(source, /socket\.AF_UNIX/);
  assert.match(source, /refusing to replace existing socket path/);
  assert.doesNotMatch(source, /subprocess|Popen|docker\.remove|unlink\(|rmdir\(/);
});

test('status-only systemd candidate passes systemd-analyze verify', () => {
  const unit = readFileSync('deploy/hostinger/vps-storage-status.service.candidate', 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'vps-storage-unit-'));
  const path = join(dir, 'vps-storage-status.service');
  try {
    writeFileSync(path, unit, { mode: 0o600 });
    const result = spawnSync('systemd-analyze', ['verify', path], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr + result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.match(unit, /RestrictAddressFamilies=AF_UNIX/);
  assert.match(unit, /NoNewPrivileges=true/);
  assert.doesNotMatch(unit, /docker|ExecStartPost|ExecStopPost|DATABASE_URL/i);
});

test('Owner Ed25519 verifier executes only synthetic resources and writes audit receipts', () => {
  const result = spawnSync('node', ['--test', 'scripts/vps-storage/owner-synthetic-executor.test.mjs'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const source = readFileSync('scripts/vps-storage/owner-synthetic-executor.mjs', 'utf8');
  assert.match(source, /verifyOwnerVpsStoragePermit/);
  assert.match(source, /SYNTHETIC_RESOURCE_REMOVED/);
  assert.match(source, /destructiveOperationsOnHost: 0/);
  assert.doesNotMatch(source, /child_process|spawn\(|execFile\(|docker\.remove|docker\.prune/);
});
