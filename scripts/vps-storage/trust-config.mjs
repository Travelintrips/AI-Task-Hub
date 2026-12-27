import { createPublicKey, createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { dirname } from "node:path";

const HEX_SHA256 = /^[0-9a-f]{64}$/;
const KEY_ID = /^[A-Za-z0-9._-]{1,64}$/;

function exactKeys(value, expected) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.hasOwn(value, key));
}

/**
 * Load a root-owned, immutable-by-policy public trust store.
 * The caller must provide a path under a root-owned directory.
 * This function never reads or accepts private key material.
 */
export async function loadVpsStorageTrustConfig(path, {
  expectedUid = 0,
  expectedGid,
  allowedModes = [0o400, 0o440],
} = {}) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new Error("absolute trust config path required");
  }
  const dir = await lstat(dirname(path));
  if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== expectedUid ||
      (expectedGid !== undefined && dir.gid !== expectedGid) ||
      (dir.mode & 0o777) !== 0o750) {
    throw new Error("trust config directory must be root-owned mode 0750");
  }
  const st = await lstat(path);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 ||
      st.uid !== expectedUid ||
      (expectedGid !== undefined && st.gid !== expectedGid) ||
      !allowedModes.includes(st.mode & 0o777) || st.size < 1 || st.size > 16384) {
    throw new Error("trust config must be a root-owned single-link regular file with mode 0400 or 0440");
  }

  const raw = JSON.parse(await readFile(path, "utf8"));
  if (!exactKeys(raw, ["version", "environment", "keys"]) ||
      raw.version !== 1 || raw.environment !== "CST-DEV" ||
      !Array.isArray(raw.keys) || raw.keys.length < 1 || raw.keys.length > 8) {
    throw new Error("invalid VPS Storage trust config schema or scope");
  }

  const keys = Object.create(null);
  const fingerprints = Object.create(null);
  for (const item of raw.keys) {
    if (!exactKeys(item, ["keyId", "algorithm", "publicKeyPem", "fingerprintSha256"]) ||
        typeof item.keyId !== "string" || !KEY_ID.test(item.keyId) ||
        item.algorithm !== "Ed25519" ||
        typeof item.publicKeyPem !== "string" || item.publicKeyPem.length > 4096 ||
        typeof item.fingerprintSha256 !== "string" || !HEX_SHA256.test(item.fingerprintSha256) ||
        Object.hasOwn(keys, item.keyId)) {
      throw new Error("invalid or duplicate VPS Storage public key entry");
    }
    const key = createPublicKey(item.publicKeyPem);
    if (key.asymmetricKeyType !== "ed25519") throw new Error("trusted key must be Ed25519");
    const actual = createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex");
    if (actual !== item.fingerprintSha256) throw new Error("trusted public key fingerprint mismatch");
    keys[item.keyId] = item.publicKeyPem;
    fingerprints[item.keyId] = actual;
  }
  return Object.freeze({
    environment: "CST-DEV",
    keys: Object.freeze(keys),
    fingerprints: Object.freeze(fingerprints),
  });
}
