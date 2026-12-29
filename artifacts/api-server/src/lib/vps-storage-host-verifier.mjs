import { createConnection } from "node:net";

const DEFAULT_SOCKET = "/run/cst-dev-vps-storage-owner-verifier/verifier.sock";
const MAX_RESPONSE_BYTES = 2048;

export async function executeVpsStorageOwnerWorktreeRemoval({
  claims, inventoryGeneratedAt, identityCompany,
  socketPath = process.env.VPS_STORAGE_OWNER_VERIFIER_SOCKET ?? DEFAULT_SOCKET,
  timeoutMs = 5000,
}) {
  if (!claims || claims.environment !== "CST-DEV" ||
      claims.category !== "dev-artifacts" ||
      claims.resourceId !== "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985" ||
      typeof claims.resourceFingerprint !== "string" ||
      typeof claims.previewDigest !== "string" ||
      typeof claims.permitId !== "string" || typeof claims.nonce !== "string" ||
      typeof inventoryGeneratedAt !== "string" ||
      !(identityCompany === "@NULL@" || (typeof identityCompany === "string" && /^[0-9]+$/.test(identityCompany))) ||
      !socketPath.startsWith("/") || socketPath.length > 240) {
    throw new Error("invalid host verifier request");
  }
  const request = {
    environment: claims.environment,
    category: claims.category,
    resourceId: claims.resourceId,
    resourceFingerprint: claims.resourceFingerprint,
    inventoryGeneratedAt,
    previewDigest: claims.previewDigest,
    permitId: claims.permitId,
    nonce: claims.nonce,
    identityCompany,
  };
  const payload = Buffer.from(JSON.stringify(request) + "\n", "utf8");
  if (payload.length > 4096) throw new Error("host verifier request too large");

  return await new Promise((resolve, reject) => {
    const socket = createConnection({ path: socketPath });
    let chunks = [];
    let bytes = 0;
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => finish(new Error("host verifier timeout")), timeoutMs);
    socket.once("connect", () => socket.write(payload));
    socket.on("data", chunk => {
      bytes += chunk.length;
      if (bytes > MAX_RESPONSE_BYTES) {
        clearTimeout(timer);
        finish(new Error("host verifier response too large"));
        return;
      }
      chunks.push(chunk);
      const joined = Buffer.concat(chunks);
      const end = joined.indexOf(10);
      if (end < 0) return;
      try {
        const response = JSON.parse(joined.subarray(0, end).toString("utf8"));
        if (response?.ok !== true || response?.code !== "OWNER_WORKTREE_REMOVED" ||
            response?.result?.status !== "owner-confirmed-worktree-removed" ||
            response?.result?.resourceId !== "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985" ||
            response?.result?.deletionEnabled !== true ||
            response?.result?.resourceOperations !== 1) {
          throw new Error("host Owner verification rejected");
        }
        clearTimeout(timer);
        finish(null, response.result);
      } catch (error) {
        clearTimeout(timer);
        finish(error instanceof Error ? error : new Error("invalid host verifier response"));
      }
    });
    socket.once("error", error => {
      clearTimeout(timer);
      finish(new Error("host Owner verifier unavailable: " + error.message));
    });
    socket.once("close", () => {
      if (!settled) {
        clearTimeout(timer);
        finish(new Error("host Owner verifier closed without response"));
      }
    });
  });
}
