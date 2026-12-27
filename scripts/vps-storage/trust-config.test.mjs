import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, createHash } from "node:crypto";
import { loadVpsStorageTrustConfig } from "./trust-config.mjs";

async function fixture(mutator = (x) => x) {
  const root = await mkdtemp(join(tmpdir(), "vps-trust-"));
  const dir = join(root, "trust");
  await mkdir(dir, { mode: 0o750 });
  await chmod(dir, 0o750);
  const pair = generateKeyPairSync("ed25519");
  const pem = pair.publicKey.export({ type: "spki", format: "pem" });
  const fingerprintSha256 = createHash("sha256")
    .update(pair.publicKey.export({ type: "spki", format: "der" })).digest("hex");
  const config = mutator({
    version: 1, environment: "CST-DEV",
    keys: [{ keyId: "owner-vps-storage-v3", algorithm: "Ed25519", publicKeyPem: pem, fingerprintSha256 }],
  });
  const path = join(dir, "trusted-keys.json");
  await writeFile(path, JSON.stringify(config), { mode: 0o400 });
  await chmod(path, 0o400);
  return { root, dir, path, pair, pem, fingerprintSha256 };
}

test("loads root-owned DEV Ed25519 trust store and exact fingerprint", async () => {
  const f = await fixture();
  try {
    const result = await loadVpsStorageTrustConfig(f.path, { expectedUid: process.getuid() });
    assert.equal(result.environment, "CST-DEV");
    assert.equal(result.keys["owner-vps-storage-v3"], f.pem);
    assert.equal(result.fingerprints["owner-vps-storage-v3"], f.fingerprintSha256);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("rejects PROD scope and fingerprint mismatch", async () => {
  for (const mutate of [
    (x) => ({ ...x, environment: "PROD" }),
    (x) => ({ ...x, keys: x.keys.map(k => ({ ...k, fingerprintSha256: "0".repeat(64) })) }),
  ]) {
    const f = await fixture(mutate);
    try { await assert.rejects(loadVpsStorageTrustConfig(f.path, { expectedUid: process.getuid() })); }
    finally { await rm(f.root, { recursive: true, force: true }); }
  }
});

test("rejects symlink, permissive file mode, duplicate key IDs and unknown fields", async () => {
  const f = await fixture();
  try {
    const link = join(f.dir, "link.json");
    await symlink(f.path, link);
    await assert.rejects(loadVpsStorageTrustConfig(link, { expectedUid: process.getuid() }));
    await chmod(f.path, 0o644);
    await assert.rejects(loadVpsStorageTrustConfig(f.path, { expectedUid: process.getuid() }));
    await chmod(f.path, 0o400);
    const raw = JSON.parse(await (await import("node:fs/promises")).readFile(f.path, "utf8"));
    raw.keys.push(raw.keys[0]);
    await writeFile(f.path, JSON.stringify(raw), { mode: 0o400 });
    await chmod(f.path, 0o400);
    await assert.rejects(loadVpsStorageTrustConfig(f.path, { expectedUid: process.getuid() }));
    raw.keys.pop(); raw.unexpected = true;
    await writeFile(f.path, JSON.stringify(raw), { mode: 0o400 });
    await chmod(f.path, 0o400);
    await assert.rejects(loadVpsStorageTrustConfig(f.path, { expectedUid: process.getuid() }));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
