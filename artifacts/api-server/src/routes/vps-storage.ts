import { Router, type IRouter } from "express";
import { readFile, stat } from "node:fs/promises";
import pg from "pg";
import { isAbsolute } from "node:path";
import { VPS_INVENTORY_FILE } from "../lib/vps-storage-credentials.ts";
import { readActiveVpsSuperAdmin } from "../lib/vps-storage-readonly-db";
import { hasRecentGoogleVerifiedVpsSession } from "../lib/vps-storage-google-session";
import { GetVpsStorageInventoryResponse } from "@workspace/api-zod";
import { consumeVpsDeletionPermitNonce } from "../lib/vps-storage-nonce-ledger.mjs";
import { recordSyntheticPermitSimulation } from "../../../../scripts/vps-storage/synthetic-receipts.mjs";
import { createVpsStorageOwnerConfirmationClaims, vpsStorageApprovalPreviewDigest } from "../lib/vps-storage-owner-approval.mjs";
import { verifyVpsStorageOwnerOnHost } from "../lib/vps-storage-host-verifier.mjs";
import type { VpsStorageOwnerHostClaims } from "../lib/vps-storage-host-verifier.mjs";
import { requireAuth, requireRole } from "../middleware/auth";

const router: IRouter = Router();
const safeText = (input: unknown, limit = 160): string =>
  typeof input === "string" ? input.slice(0, limit) : "";

router.get("/system/vps-storage", requireAuth, requireRole("super_admin"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development") {
    res.sendStatus(404); return;
  }
  if (process.env.VPS_STORAGE_INVENTORY_READONLY_ENABLED !== "true") {
    res.status(503).json({ error: "Inventaris read-only DEV belum diaktifkan" }); return;
  }
  // Passwordless DEV dashboard access cannot authorize infrastructure inventory.
  // Require an independently Supabase-verified Google-linked identity minted
  // by /auth/google within ten minutes; re-check live account status in DEV DB.
  if (!hasRecentGoogleVerifiedVpsSession(req.user)) {
    res.status(403).json({ error: "Recent Google-verified Super Admin identity required" });
    return;
  }
  // This readback must not use the shared DEV postgres/BYPASSRLS pool.
  const readback = await readActiveVpsSuperAdmin(req.user);
  if (readback === "unavailable") {
    res.status(503).json({ error: "Least-privilege DEV identity reader unavailable" });
    return;
  }
  if (readback !== "match") {
    res.status(403).json({ error: "Active Super Admin identity mismatch" });
    return;
  }
  const source = process.env.VPS_STORAGE_INVENTORY_PATH;
  if (!source || !isAbsolute(source) ||
      (process.env.VPS_STORAGE_CREDENTIAL_MODE === "files" && source !== VPS_INVENTORY_FILE)) {
    res.status(503).json({ error: "Inventaris host belum dihubungkan" }); return;
  }
  try {
    const meta = await stat(source);
    if (!meta.isFile() || meta.size > 2_000_000 || meta.size === 0) throw Error("Invalid source");
    const raw: unknown = JSON.parse(await readFile(source, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Invalid inventory");
    const inventory = raw as Record<string, unknown>;
    if (inventory.readOnly !== true || typeof inventory.generatedAt !== "string" ||
        !Number.isFinite(Date.parse(inventory.generatedAt)) ||
        Date.parse(inventory.generatedAt) < Date.now() - 3 * 60 * 60 * 1000 ||
        Date.parse(inventory.generatedAt) > Date.now() + 5 * 60 * 1000 ||
        !Array.isArray(inventory.categories) || inventory.categories.length > 20)
      throw Error("Invalid inventory");
    const categories = inventory.categories.map((entry: unknown) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw Error("Invalid category");
      const category = entry as Record<string, unknown>;
      if (!Array.isArray(category.items) || category.items.length > 3000) throw Error("Invalid items");
      return {
        id: safeText(category.id, 80),
        title: safeText(category.title, 160),
        items: category.items.map((item: unknown) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("Invalid item");
          const value = item as Record<string, unknown>;
          return {
            id: safeText(value.id, 160),
            name: safeText(value.name, 240),
            sizeDisplay: safeText(value.sizeDisplay, 60),
            created: safeText(value.created, 100),
            protected: true,
            reason: safeText(value.reason, 240),
            ...(typeof value.resourceFingerprint === "string" && /^[a-f0-9]{64}$/.test(value.resourceFingerprint)
              ? { resourceFingerprint: value.resourceFingerprint } : {}),
          };
        }),
      };
    });
    res.status(200).json(GetVpsStorageInventoryResponse.parse({
      generatedAt: inventory.generatedAt, readOnly: true, categories,
    }));
  } catch {
    res.status(503).json({ error: "Inventaris tidak tersedia atau tidak valid" });
  }
});

// Owner approval consumes a one-use nonce and records synthetic receipts only.
// This endpoint NEVER invokes Docker, a host socket, or a filesystem operation.
router.post("/system/vps-storage/owner-approval", requireAuth, requireRole("super_admin"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development" ||
      process.env.VPS_STORAGE_OWNER_APPROVAL_ENABLED !== "true") { res.sendStatus(404); return; }
  if (!hasRecentGoogleVerifiedVpsSession(req.user)) {
    res.status(403).json({ error: "Recent Google-verified Super Admin identity required" }); return;
  }
  const readback = await readActiveVpsSuperAdmin(req.user);
  if (readback !== "match") {
    res.status(readback === "unavailable" ? 503 : 403).json({ error: "Active Super Admin identity verification failed" }); return;
  }
  const body = req.body as Record<string, unknown> | undefined;
  const category = typeof body?.category === "string" ? body.category : "";
  const resourceId = typeof body?.resourceId === "string" ? body.resourceId : "";
  const submittedFingerprint = typeof body?.resourceFingerprint === "string" ? body.resourceFingerprint : "";
  const submittedGeneratedAt = typeof body?.inventoryGeneratedAt === "string" ? body.inventoryGeneratedAt : "";
  const source = process.env.VPS_STORAGE_INVENTORY_PATH;
  const receiptDir = process.env.VPS_STORAGE_OWNER_RECEIPT_DIR;
  const dsn = process.env.SUPABASE_DATABASE_URL_DEV;
  if (!source || !isAbsolute(source) || !receiptDir || !isAbsolute(receiptDir) || !dsn) {
    res.status(503).json({ error: "Owner confirmation DEV dependencies unavailable" }); return;
  }
  let client: pg.Client | undefined;
  try {
    const meta = await stat(source);
    if (!meta.isFile() || meta.size < 1 || meta.size > 2_000_000) throw new Error("invalid inventory source");
    const inventory = JSON.parse(await readFile(source, "utf8")) as Record<string, unknown>;
    if (inventory.readOnly !== true || typeof inventory.generatedAt !== "string" ||
        Date.parse(inventory.generatedAt) < Date.now() - 3 * 60 * 60 * 1000 ||
        Date.parse(inventory.generatedAt) > Date.now() + 5 * 60 * 1000 ||
        inventory.generatedAt !== submittedGeneratedAt) {
      res.status(409).json({ error: "Inventaris berubah atau kedaluwarsa; perbarui preview" }); return;
    }
    const current = vpsStorageApprovalPreviewDigest(inventory, category, resourceId);
    if (current.resourceFingerprint !== submittedFingerprint) {
      res.status(409).json({ error: "Fingerprint resource berubah; perbarui preview" }); return;
    }
    const claims = createVpsStorageOwnerConfirmationClaims({
      userId: req.user!.id, email: req.user!.email, category: current.category,
      resourceId: current.resourceId, resourceFingerprint: current.resourceFingerprint,
      previewDigest: current.previewDigest,
    });
    client = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 5000,
      statement_timeout: 7000, query_timeout: 9000, application_name: "vps-storage-owner-confirmation-dev" });
    await client.connect();
    const nonceConsumed = await consumeVpsDeletionPermitNonce(client, claims);
    if (!nonceConsumed) { res.status(409).json({ error: "Konfirmasi sudah digunakan; perbarui preview" }); return; }
    // A consumed nonce alone is insufficient: the VPS host independently
    // verifies the live inventory fingerprint and Google Owner identity.
    // The host verifier is read-only and explicitly cannot perform deletion.
    const hostVerification = await verifyVpsStorageOwnerOnHost({
      // Runtime claims are validated by createVpsStorageOwnerConfirmationClaims;
      // its legacy JS declaration is broader than the verifier's exact contract.
      claims: claims as unknown as VpsStorageOwnerHostClaims,
      inventoryGeneratedAt: inventory.generatedAt,
      identityCompany: req.user!.companyId == null ? "@NULL@" : String(req.user!.companyId),
    });
    const receipt = await recordSyntheticPermitSimulation({ ...claims, verified: true, nonceConsumed: true,
      hostVerified: true }, {
      receiptDir, expectedUid: process.getuid?.(),
    });
    res.status(200).json({
      status: "owner-confirmed-host-verified-simulation-only", permitId: claims.permitId,
      nonceConsumed: true, hostVerified: true, hostOwner: hostVerification.owner,
      receiptCount: receipt.receipts.length,
      receiptIds: receipt.receipts.map((x: { receiptId: string }) => x.receiptId),
      resourceOperations: 0, deletionEnabled: false,
    });
  } catch {
    res.status(409).json({ error: "Konfirmasi Owner ditolak atau receipt gagal dicatat" });
  } finally {
    await client?.end().catch(() => undefined);
  }
});

export default router;
