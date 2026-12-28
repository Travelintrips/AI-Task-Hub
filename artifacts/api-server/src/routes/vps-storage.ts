import { Router, type IRouter } from "express";
import { readFile, stat } from "node:fs/promises";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { VPS_INVENTORY_FILE } from "../lib/vps-storage-credentials.ts";
import { readActiveVpsSuperAdmin } from "../lib/vps-storage-readonly-db";
import { hasRecentGoogleVerifiedVpsSession } from "../lib/vps-storage-google-session";
import { GetVpsStorageInventoryResponse } from "@workspace/api-zod";
import { verifyOwnerVpsStoragePermit } from "../../../../scripts/vps-storage/owner-permit-verifier.mjs";
import { consumeVpsDeletionPermitNonce } from "../lib/vps-storage-nonce-ledger.mjs";
import { recordSyntheticPermitSimulation } from "../../../../scripts/vps-storage/synthetic-receipts.mjs";
import { isVpsStorageApprovalActorBound, vpsStorageApprovalPreviewDigest } from "../lib/vps-storage-owner-approval.mjs";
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

// Prepare a short-lived, one-resource CST-DEV approval payload for local Owner signing.
router.get("/system/vps-storage/owner-approval-payload", requireAuth, requireRole("super_admin"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development" ||
      process.env.VPS_STORAGE_OWNER_APPROVAL_ENABLED !== "true") { res.sendStatus(404); return; }
  if (!hasRecentGoogleVerifiedVpsSession(req.user)) { res.status(403).json({ error: "Recent Google-verified Super Admin identity required" }); return; }
  const readback = await readActiveVpsSuperAdmin(req.user);
  if (readback !== "match") { res.status(readback === "unavailable" ? 503 : 403).json({ error: "Active Super Admin identity verification failed" }); return; }
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const resourceId = typeof req.query.resourceId === "string" ? req.query.resourceId : "";
  const source = process.env.VPS_STORAGE_INVENTORY_PATH;
  const keyId = process.env.VPS_STORAGE_OWNER_KEY_ID;
  if (!source || !isAbsolute(source) || !keyId) { res.status(503).json({ error: "Owner approval DEV dependencies unavailable" }); return; }
  try {
    const meta = await stat(source);
    if (!meta.isFile() || meta.size < 1 || meta.size > 2_000_000) throw new Error("invalid inventory source");
    const inventory = JSON.parse(await readFile(source, "utf8")) as Record<string, unknown>;
    if (inventory.readOnly !== true || typeof inventory.generatedAt !== "string" ||
        Date.parse(inventory.generatedAt) < Date.now() - 3 * 60 * 60 * 1000 ||
        Date.parse(inventory.generatedAt) > Date.now() + 5 * 60 * 1000) throw new Error("stale inventory");
    const current = vpsStorageApprovalPreviewDigest(inventory, category, resourceId);
    const now = Date.now();
    const payload = {
      version: 1, environment: "CST-DEV", permitId: randomUUID(), nonce: randomUUID(),
      keyId, category: current.category, resourceId: current.resourceId,
      resourceFingerprint: current.resourceFingerprint, previewDigest: current.previewDigest,
      requesterSubject: `vps-storage-panel:${req.user!.id}`,
      approverSubject: req.user!.email,
      approvalReference: `vps-storage-owner-approval:${randomUUID()}`,
      reason: "Owner-approved synthetic no-op verification only; no resource operation is authorized.",
      issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 4 * 60_000).toISOString(),
      maxOperations: 1,
    };
    res.status(200).json({ payload, signingCommand: "& 'C:\\Program Files\\nodejs\\node.exe' '\\\\wsl.localhost\\CST-B00106-Ubuntu-24.04\\home\\ubuntu\\.config\\cst\\vps-storage\\sign-permit-windows.mjs' 'C:\\Users\\HP\\Downloads\\vps-storage-owner-permit.json' 'C:\\Users\\HP\\Downloads\\vps-storage-owner-permit.signed.json'" });
  } catch { res.status(409).json({ error: "Resource is not eligible for an Owner approval payload" }); }
});

// Owner approval consumes a one-use nonce and records synthetic receipts only.
// This endpoint NEVER invokes Docker, a host socket, or a filesystem operation.
router.post("/system/vps-storage/owner-approval", requireAuth, requireRole("super_admin"), async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development" ||
      process.env.VPS_STORAGE_OWNER_APPROVAL_ENABLED !== "true") {
    res.sendStatus(404); return;
  }
  if (!hasRecentGoogleVerifiedVpsSession(req.user)) {
    res.status(403).json({ error: "Recent Google-verified Super Admin identity required" }); return;
  }
  const readback = await readActiveVpsSuperAdmin(req.user);
  if (readback !== "match") {
    res.status(readback === "unavailable" ? 503 : 403).json({ error: "Active Super Admin identity verification failed" }); return;
  }
  const body = req.body as Record<string, unknown> | undefined;
  const envelope = body?.envelope;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    res.status(400).json({ error: "Signed Owner permit envelope required" }); return;
  }
  const payload = (envelope as Record<string, unknown>).payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    res.status(400).json({ error: "Invalid Owner permit payload" }); return;
  }
  const claims = payload as Record<string, unknown>;
  if (claims.environment !== "CST-DEV" || typeof claims.category !== "string" ||
      typeof claims.resourceId !== "string" || typeof claims.previewDigest !== "string" ||
      typeof claims.resourceFingerprint !== "string" ||
      !isVpsStorageApprovalActorBound(claims, { userId: req.user!.id, email: req.user!.email,
        expectedKeyId: process.env.VPS_STORAGE_OWNER_KEY_ID ?? "" })) {
    res.status(400).json({ error: "Permit scope or resource binding invalid" }); return;
  }
  const source = process.env.VPS_STORAGE_INVENTORY_PATH;
  const receiptDir = process.env.VPS_STORAGE_OWNER_RECEIPT_DIR;
  const dsn = process.env.SUPABASE_DATABASE_URL_DEV;
  const trustPath = process.env.VPS_STORAGE_OWNER_TRUST_PATH;
  if (!source || !isAbsolute(source) || !receiptDir || !isAbsolute(receiptDir) ||
      !dsn || !trustPath || !isAbsolute(trustPath)) {
    res.status(503).json({ error: "Owner approval DEV dependencies unavailable" }); return;
  }
  let client: pg.Client | undefined;
  try {
    const meta = await stat(source);
    if (!meta.isFile() || meta.size < 1 || meta.size > 2_000_000) throw new Error("invalid inventory source");
    const inventory = JSON.parse(await readFile(source, "utf8")) as Record<string, unknown>;
    if (inventory.readOnly !== true || typeof inventory.generatedAt !== "string" ||
        Date.parse(inventory.generatedAt) < Date.now() - 3 * 60 * 60 * 1000 ||
        Date.parse(inventory.generatedAt) > Date.now() + 5 * 60 * 1000) throw new Error("stale inventory");
    const current = vpsStorageApprovalPreviewDigest(inventory, claims.category, claims.resourceId);
    if (current.previewDigest !== claims.previewDigest ||
        current.resourceFingerprint !== claims.resourceFingerprint) {
      res.status(409).json({ error: "Resource snapshot changed; refresh preview and request a new Owner signature" });
      return;
    }
    client = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 5000,
      statement_timeout: 7000, query_timeout: 9000, application_name: "vps-storage-owner-approval-dev" });
    await client.connect();
    const verified = await verifyOwnerVpsStoragePermit(envelope, {
      trustConfigPath: trustPath, expectedUid: 0,
      expectedPreviewDigest: current.previewDigest,
      expectedResourceFingerprint: current.resourceFingerprint,
      expectedCategory: current.category, expectedResourceId: current.resourceId,
      consumeNonce: (permit: Record<string, unknown>) => consumeVpsDeletionPermitNonce(client!, permit),
    });
    const receipt = await recordSyntheticPermitSimulation(verified, {
      receiptDir, expectedUid: process.getuid?.(),
    });
    res.status(200).json({
      status: "approved-simulation-only",
      permitId: verified.permitId,
      nonceConsumed: true,
      receiptCount: receipt.receipts.length,
      receiptIds: receipt.receipts.map((x: { receiptId: string }) => x.receiptId),
      resourceOperations: 0,
      deletionEnabled: false,
    });
  } catch {
    res.status(409).json({ error: "Owner permit rejected or receipt could not be recorded" });
  } finally {
    await client?.end().catch(() => undefined);
  }
});

export default router;
