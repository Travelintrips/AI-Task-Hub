import { attachRecoveryPlanRoutes } from "./b00106-recovery-plan";
import { planConfigured } from "../lib/b00106-recovery-plan";
import { Router, type IRouter, type Request, type Response } from "express";
import { eq, asc, getTableColumns, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { recentGoogleOAuthEvidenceAt } from "../lib/vps-storage-google-session";
import { hasRecentVerifiedGpt02DevGoogleOperator } from "../lib/gpt02-google-auth-gate.mjs";
import { classifyExistingGpt02GoogleAppSession } from "../lib/gpt02-google-session-status.mjs";
import { inspectB00106V2LiveOwnerIdentity } from "../lib/b00106-postnative-v2-live-owner-identity.mjs";
import { bindB00106OwnerMailRecipient } from "../lib/b00106-owner-mail-identity.mjs";
import { issueB00106OwnerHttpCsrf } from "../lib/b00106-owner-http-guard.mjs";
import { createB00106OwnerOtpHttpRouter } from "../lib/b00106-owner-otp-http-router.mjs";
import { createB00106OwnerOtpStatusHandler } from "../lib/b00106-owner-otp-status.mjs";
import { createB00106OwnerIdentityOnlyOtpHandlers } from "../lib/b00106-owner-identity-only-otp.mjs";
import { createB00106OwnerIdentityRuntimePorts } from "../lib/b00106-owner-identity-runtime-ports.mjs";
import { createIssue1947Phase0PreconsentHandlers } from "../lib/issue1947_phase0_preconsent_http.mjs";
import { createIssue1947Phase0PreconsentRuntimePorts } from "../lib/issue1947_phase0_preconsent_runtime_ports.mjs";
import { createB00106OwnerRuntimePorts } from "../lib/b00106-owner-runtime-ports.mjs";
import { createB00106RecoveryRuntimePorts, createB00106SuccessorRuntimePorts } from "../lib/b00106-recovery-runtime-ports.mjs";
import { createB00106RecoveryOtpHandlers, createB00106SuccessorOtpHandlers } from "../lib/b00106-recovery-owner-otp-http.mjs";
import { isB00106SuccessorLiveEnabled, successorReleaseRequested } from "../lib/b00106-successor-runtime-gate.mjs";
import { isB00106RecoveryLiveEnabled } from "../lib/b00106-recovery-runtime-gate.mjs";
import {
  selectUniqueActiveGoogleDevProfile,
  trustedGoogleDevProfilePin,
  profileMatchesTrustedGoogleDevPin,
  selectB00106CanonicalGlobalOwner,
} from "../lib/google-dev-profile-match";
import { createClient } from "@supabase/supabase-js";
import { db, usersTable, type UserRole, USER_ROLES } from "@workspace/db";
import { signToken, requireAuth, requireRole, type AuthUser } from "../middleware/auth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const isProduction = process.env.NODE_ENV === "production";

const devPasswordlessLoginEnabled = (() => {
  const baseUrl = process.env.PUBLIC_APP_BASE_URL?.trim().replace(/\/+$/, "");
  return (
    !isProduction &&
    process.env.DEV_PASSWORDLESS_LOGIN === "true" &&
    baseUrl === "https://dev-ai-task.cstlogistic.co.id"
  );
})();

function getSupabaseAuthConfig() {
  const supabaseUrl = (
    isProduction
      ? process.env.SUPABASE_URL
      : process.env.SUPABASE_URL_DEV || process.env.SUPABASE_URL
  )?.trim();
  const publishableKey = (
    isProduction
      ? process.env.SUPABASE_ANON_KEY
      : process.env.SUPABASE_ANON_KEY_DEV || process.env.SUPABASE_ANON_KEY
  )?.trim();

  return { supabaseUrl, publishableKey };
}

// ─── POST /auth/setup ──────────────────────────────────────────────────────────
// Creates first super_admin when no users exist. Use only on initial setup.

router.post("/auth/setup", async (req: Request, res: Response): Promise<void> => {
  const { name, email, password, companyId } = req.body as {
    name?: string; email?: string; password?: string; companyId?: string;
  };

  if (!name || !email || !password) {
    res.status(400).json({ error: "name, email, and password are required" });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" });
    return;
  }

  const existingCount = await db.select({ id: usersTable.id }).from(usersTable).limit(1);
  if (existingCount.length > 0) {
    res.status(409).json({ error: "Setup already completed. Use /auth/login to sign in." });
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const [user] = await db.insert(usersTable).values({
    name,
    email: email.toLowerCase().trim(),
    passwordHash,
    role: "super_admin",
    companyId: companyId ?? "default",
    isActive: true,
  }).returning();

  logger.info({ userId: user.id, email: user.email }, "Super admin created via /auth/setup");

  const token = signToken({
    id: user.id,
    email: user.email,
    role: user.role as UserRole,
    companyId: user.companyId,
    name: user.name,
  });

  res.status(201).json({
    message: "Super admin created successfully",
    token,
    user: safeUser(user),
  });
});

// ─── POST /auth/login ──────────────────────────────────────────────────────────

router.post("/auth/login", async (req: Request, res: Response): Promise<void> => {
  // Public DEV email-only login is not an OTP challenge or verified identity.
  // Do not mint a JWT just because an email exists, particularly for Super
  // Admin. Reuse the existing verified Supabase Google OAuth route instead.
  // Keep production password login completely unchanged.
  if (devPasswordlessLoginEnabled) {
    res.status(403).json({ error: "Verified Google login required on DEV" });
    return;
  }

  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    res.status(400).json({ error: "email and password are required" });
    return;
  }

  try {
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.email, email.toLowerCase().trim()))
      .limit(1);

    if (!user || !user.isActive || !user.passwordHash) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    await db
      .update(usersTable)
      .set({ lastLoginAt: new Date() })
      .where(eq(usersTable.id, user.id));

    const token = signToken({
      id: user.id,
      email: user.email,
      role: user.role as UserRole,
      companyId: user.companyId,
      name: user.name,
    });

    logger.info({ userId: user.id, role: user.role, companyId: user.companyId, passwordless: false }, "User logged in");

    res.json({ token, user: safeUser(user) });
  } catch (err) {
    logger.error({ err }, "POST /auth/login failed — database unavailable");
    res.status(503).json({ error: "Login service temporarily unavailable" });
  }
});

// ─── Google Sign-In via Supabase OAuth ─────────────────────────────────────────

router.get("/auth/google/start", (_req: Request, res: Response): void => {
  const { supabaseUrl } = getSupabaseAuthConfig();
  const appBaseUrl = process.env.PUBLIC_APP_BASE_URL?.trim();

  if (!supabaseUrl || !appBaseUrl) {
    res.status(503).json({ error: "Google login is not configured" });
    return;
  }

  const authorizeUrl = new URL("/auth/v1/authorize", supabaseUrl);
  authorizeUrl.searchParams.set("provider", "google");
  authorizeUrl.searchParams.set("redirect_to", appBaseUrl.replace(/\/$/, "") + "/");
  res.redirect(302, authorizeUrl.toString());
});

router.post("/auth/google", async (req: Request, res: Response): Promise<void> => {
  const { accessToken } = req.body as { accessToken?: string };
  const { supabaseUrl, publishableKey } = getSupabaseAuthConfig();
  const exactDevHandoff = !isProduction && process.env.APP_ENV === "development" &&
    process.env.PUBLIC_APP_BASE_URL?.replace(/\/+$/, "") === "https://dev-ai-task.cstlogistic.co.id" &&
    req.hostname === "dev-ai-task.cstlogistic.co.id";
  let handoffStage = "provider";
  if (exactDevHandoff) res.setHeader("Cache-Control", "no-store");

  if (!accessToken) {
    res.status(400).json({ error: "Supabase access token is required" });
    return;
  }
  if (!supabaseUrl || !publishableKey) {
    res.status(503).json({ error: "Google login is not configured" });
    return;
  }

  try {
    const supabase = createClient(supabaseUrl, publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user) {
      if (exactDevHandoff && error && (error.status === undefined || error.status === 429 || error.status >= 500)) {
        logger.warn({ stage: "provider" }, "DEV Google handoff unavailable");
        res.status(503).json({ error: "DEV Google handoff temporarily unavailable", stage: "provider" });
        return;
      }
      res.status(401).json({ error: "Invalid Supabase session" });
      return;
    }

    const authUser = data.user;
    const email = authUser.email?.toLowerCase().trim();
    const primaryProvider = authUser.app_metadata?.provider;
    const linkedProviders = Array.isArray(authUser.app_metadata?.providers)
      ? authUser.app_metadata.providers
      : [];
    const hasGoogleIdentity =
      primaryProvider === "google" ||
      linkedProviders.includes("google") ||
      (authUser.identities ?? []).some((identity) => identity.provider === "google");

    if (!email || !authUser.email_confirmed_at || !hasGoogleIdentity) {
      res.status(401).json({ error: "Verified Google account required" });
      return;
    }

    if (!isProduction) {
      handoffStage = "profile";
      // Reuse verified Supabase Auth app_metadata, as existing PROD OAuth does.
      // Never trust user_metadata or infer the preferred role from a duplicate.
      const pin = trustedGoogleDevProfilePin(authUser.app_metadata, USER_ROLES);
      if (pin === "invalid") {
        res.status(403).json({ error: "Invalid canonical Google account binding" });
        return;
      }
      // CST-DEV has TEXT IDs, nullable email/company, and duplicate normalized
      // email values. Detect ambiguity before choosing a profile for JWT minting.
      const projection = {
        ...getTableColumns(usersTable),
        loginStatus: sql<string>`"users"."status"`,
      };
      const matchingProfiles = await db
        .select(projection)
        .from(usersTable)
        .where(sql`lower(btrim(${usersTable.email})) = ${email}`)
        .limit(2);
      let uniqueProfile = selectUniqueActiveGoogleDevProfile(matchingProfiles, USER_ROLES);
      if (pin !== "absent") {
        if (matchingProfiles.length > 1) {
          // Pin is a SELECT filter, never a role grant: re-check the exact
          // TEXT user ID and verified email in the database, then re-check
          // real role, company, is_active and status before signing a JWT.
          const pinnedProfiles = await db
            .select(projection)
            .from(usersTable)
            .where(sql`lower(btrim(${usersTable.email})) = ${email}
              AND ${usersTable.id}::text = ${pin.id}`)
            .limit(2);
          uniqueProfile = selectUniqueActiveGoogleDevProfile(pinnedProfiles, USER_ROLES);
        }
        if (!profileMatchesTrustedGoogleDevPin(uniqueProfile, pin)) uniqueProfile = null;
      }
      if (!uniqueProfile) {
        res.status(403).json({ error: "Google account is not registered, active and unambiguous" });
        return;
      }
      // Keep the original API response and signed JWT field shape unchanged.
      const { loginStatus: _loginStatus, ...registeredUser } = uniqueProfile;

      handoffStage = "login_record";
      let loginUser = registeredUser;
      if (exactDevHandoff) {
        // CST-DEV has TEXT user IDs, nullable INTEGER company ID and
        // timestamp-without-time-zone columns. Bind the exact verified
        // profile using TEXT comparisons instead of legacy schema assumptions.
        // No JWT may be minted if the profile changed or the write failed.
        const [updated] = await db.update(usersTable)
          .set({ lastLoginAt: sql`now()`, updatedAt: sql`now()` })
          .where(sql`${usersTable.id}::text = ${String(registeredUser.id)}
            AND lower(btrim(${usersTable.email})) = ${email}
            AND ${usersTable.role} = ${registeredUser.role}
            AND ${usersTable.companyId}::text IS NOT DISTINCT FROM ${registeredUser.companyId == null ? null : String(registeredUser.companyId)}::text
            AND ${usersTable.isActive} IS TRUE AND "users"."status" = 'active'
            AND (${pin !== "absent"} OR (SELECT count(*) FROM "users" AS candidate WHERE lower(btrim(candidate."email")) = ${email}) = 1)`)
          .returning(projection);
        if (!updated || !selectUniqueActiveGoogleDevProfile([updated], USER_ROLES) ||
            String(updated.id) !== String(registeredUser.id) || updated.role !== registeredUser.role ||
            updated.companyId !== registeredUser.companyId || updated.email?.trim().toLowerCase() !== email ||
            (pin !== "absent" && !profileMatchesTrustedGoogleDevPin(updated, pin))) {
          res.status(403).json({ error: "Google account is not registered, active and unambiguous" });
          return;
        }
        const { loginStatus: _updatedStatus, ...confirmed } = updated;
        loginUser = confirmed;
      } else {
        await db.update(usersTable).set({ lastLoginAt: new Date() })
          .where(eq(usersTable.id, registeredUser.id));
      }

      // getUser(accessToken) above already validated the exact Supabase token.
      // Its AMR plus the Google identity's last-sign-in timestamp must show
      // recent actual Google OAuth, not merely a historically linked provider.
      const decoded = registeredUser.role === "super_admin" ? jwt.decode(accessToken) : null;
      const authMethods = decoded && typeof decoded === "object" ? decoded.amr : undefined;
      const verifiedGoogleOAuthAt = recentGoogleOAuthEvidenceAt(
        authMethods, authUser.identities, linkedProviders, Date.now(),
        authUser.last_sign_in_at,
      );

      handoffStage = "session";
      // Serialize verified profile before issuing any application JWT.
      const responseUser = safeUser({ ...loginUser, lastLoginAt: exactDevHandoff ? loginUser.lastLoginAt : new Date() });
      const token = signToken({
        id: loginUser.id,
        email: loginUser.email,
        role: loginUser.role as UserRole,
        companyId: loginUser.companyId,
        name: loginUser.name,
        ...(registeredUser.role === "super_admin" && verifiedGoogleOAuthAt !== null && loginUser.role === "super_admin"
          ? {
              authSource: "supabase_google_identity" as const,
              authSupabaseId: authUser.id,
              authVerifiedAt: verifiedGoogleOAuthAt,
            }
          : {}),
      });

      logger.info(
        { userId: loginUser.id, email, role: loginUser.role },
        "DEV user logged in with Google via Supabase OAuth",
      );

      res.json({ token, user: responseUser });
      return;
    }

    const metadata = authUser.app_metadata ?? {};
    const aiTaskId = typeof metadata.ai_task_user_id === "string"
      ? metadata.ai_task_user_id
      : "";
    const aiTaskRole = typeof metadata.ai_task_role === "string"
      ? metadata.ai_task_role
      : "";
    const aiTaskCompanyId = typeof metadata.ai_task_company_id === "string"
      ? metadata.ai_task_company_id
      : "default";
    const aiTaskName = typeof metadata.ai_task_name === "string" && metadata.ai_task_name.trim()
      ? metadata.ai_task_name.trim()
      : (authUser.user_metadata?.full_name ?? email);
    const aiTaskActive = metadata.ai_task_active === true;

    if (
      !aiTaskId ||
      !aiTaskActive ||
      !USER_ROLES.includes(aiTaskRole as UserRole)
    ) {
      res.status(403).json({ error: "Google account is not registered or is inactive" });
      return;
    }

    const role = aiTaskRole as UserRole;
    const token = signToken({
      // Legacy modules type AuthUser.id as number, but production user IDs are TEXT.
      // Keep the runtime string intact inside the signed JWT.
      id: aiTaskId as unknown as number,
      email,
      role,
      companyId: aiTaskCompanyId,
      name: aiTaskName,
    });

    const now = new Date().toISOString();
    const user = {
      id: aiTaskId,
      companyId: aiTaskCompanyId,
      name: aiTaskName,
      email,
      role,
      division: null,
      phone: null,
      isActive: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };

    logger.info(
      { userId: aiTaskId, email, role },
      "User logged in with Google via Supabase OAuth",
    );

    res.json({ token, user });
  } catch (err) {
    if (exactDevHandoff) {
      // Never print exceptions, OAuth tokens, DB parameters or user data.
      logger.warn({ stage: handoffStage }, "DEV Google handoff unavailable");
      res.status(503).json({ error: "DEV Google handoff temporarily unavailable", stage: handoffStage });
      return;
    }
    logger.warn({ err }, "Supabase Google login verification failed");
    res.status(401).json({ error: "Google login verification failed" });
  }
});

// B001-06: reuse the canonical Auth Admin app_metadata pin already required
// by DEV Google login. No first-match fallback, email-only identity, token
// mint, Owner consent, OTP issue, DB write or PROD permission here.
async function readB00106CanonicalCurrentOwner({
  verifiedGoogleEmail, providerAppMetadata, signedAppUser,
}: {
  verifiedGoogleEmail: string; providerAppMetadata: unknown;
  signedAppUser: AuthUser;
}) {
  // Provider authentication MUST already have succeeded through getUser().
  // The signed JWT must name the exact same current database Owner profile.
  const pin = trustedGoogleDevProfilePin(providerAppMetadata, USER_ROLES);
  if (pin === "invalid") return null;
  const columns = {
    id: usersTable.id, email: usersTable.email, role: usersTable.role,
    companyId: usersTable.companyId, isActive: usersTable.isActive,
    loginStatus: sql<string>`"users"."status"`,
  };
  const matchingProfiles = await db.select(columns).from(usersTable)
    .where(sql`lower(btrim(${usersTable.email})) = ${verifiedGoogleEmail}`)
    .limit(2);
  let pinnedProfiles: typeof matchingProfiles | undefined;
  if (matchingProfiles.length > 1 && pin !== "absent") {
    // Pin is only a selector. Re-query the database using BOTH the
    // verified provider email AND exact current TEXT ID, then revalidate
    // active status, global company, role, JWT identity and Google pin.
    pinnedProfiles = await db.select(columns).from(usersTable)
      .where(sql`lower(btrim(${usersTable.email})) = ${verifiedGoogleEmail}
        AND ${usersTable.id}::text = ${pin.id}`)
      .limit(2);
  }
  return selectB00106CanonicalGlobalOwner({
    matchingProfiles, pinnedProfiles, providerAppMetadata,
    signedAppUser, verifiedGoogleEmail, allowedRoles: USER_ROLES,
  });
}

// GPT02 operator identity READINESS only. Dashboard DEV login remains passwordless.
// This endpoint does not sign an approval, issue a nonce/grant, create a task or dispatch.
// It checks a separately verified Google identity against the active Hub Super Admin.
// A Google access token alone does not prove fresh, command-bound operator consent.
router.post("/auth/gpt02/operator-identity-preflight", requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    if (isProduction || !devPasswordlessLoginEnabled) {
      res.status(404).json({ error: "Not available" });
      return;
    }
    if (req.user?.role !== "super_admin") {
      res.status(403).json({ error: "SUPER_ADMIN_REQUIRED" });
      return;
    }
    // A role label alone or an old email-only app JWT is never consent.
    if (!hasRecentVerifiedGpt02DevGoogleOperator(req.user)) {
      res.status(403).json({ error: "GPT02_FRESH_GOOGLE_OPERATOR_REQUIRED" });
      return;
    }
    const { accessToken } = req.body as { accessToken?: unknown };
    if (typeof accessToken !== "string" || accessToken.length < 20 || accessToken.length > 8192) {
      res.status(400).json({ error: "VERIFIED_GOOGLE_IDENTITY_REQUIRED" });
      return;
    }
    const { supabaseUrl, publishableKey } = getSupabaseAuthConfig();
    if (!supabaseUrl || !publishableKey) {
      res.status(503).json({ error: "IDENTITY_PROVIDER_UNAVAILABLE" });
      return;
    }
    try {
      const supabase = createClient(supabaseUrl, publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error } = await supabase.auth.getUser(accessToken);
      const googleUser = data.user;
      const email = googleUser?.email?.trim().toLowerCase();
      const providers = googleUser?.app_metadata?.providers;
      const hasGoogleIdentity = googleUser?.app_metadata?.provider === "google" ||
        (Array.isArray(providers) && providers.includes("google")) ||
        googleUser?.identities?.some((x) => x.provider === "google") === true;
      if (error || !email || !googleUser?.email_confirmed_at || !hasGoogleIdentity) {
        res.status(403).json({ error: "INDEPENDENT_GOOGLE_IDENTITY_NOT_VERIFIED" });
        return;
      }
      // Exact currently active Owner (not a first-email-match). The same
      // Auth Admin pin used by DEV Google login disambiguates a duplicate
      // normalized email without granting any extra role or consent.
      const activeAdmin = await readB00106CanonicalCurrentOwner({
        verifiedGoogleEmail: email,
        providerAppMetadata: googleUser.app_metadata,
        signedAppUser: req.user,
      });
      if (!activeAdmin) {
        res.status(403).json({ error: "SUPER_ADMIN_ACCOUNT_MISMATCH" });
        return;
      }
      // getUser(accessToken) authenticated the Supabase response. Decoded
      // AMR is only consulted AFTER that network authentication succeeds.
      const googleJwt = jwt.decode(accessToken);
      const methods = googleJwt && typeof googleJwt === "object" ? googleJwt.amr : undefined;
      const verifiedGoogleAt = recentGoogleOAuthEvidenceAt(
        methods, googleUser.identities, providers, Date.now(), googleUser.last_sign_in_at,
      );
      try {
        inspectB00106V2LiveOwnerIdentity({
          signedAppUser: req.user, liveSupabaseUser: googleUser,
          activeDbUser: activeAdmin, verifiedGoogleAt,
        });
        // Server constructs the future OTP mail recipient from its own unique
        // active DB Owner record; never from a browser-supplied email field.
        bindB00106OwnerMailRecipient({
          signedAppUser: req.user, liveSupabaseUser: googleUser,
          activeDbUser: activeAdmin, verifiedGoogleAt,
        });
      } catch {
        res.status(403).json({ error: "B00106_V2_OWNER_IDENTITY_NOT_BOUND" });
        return;
      }
      // Only after authenticated getUser + current active Owner DB match.
      // The challenge remains unavailable unless the dedicated DEV feature
      // is explicitly enabled; it never sends mail or approves the job.
      const b00106HttpCsrfChallenge = process.env.B00106_OWNER_OTP_ISSUE_ENABLED === "true"
        ? issueB00106OwnerHttpCsrf({
          authorization: req.headers.authorization,
          appUser: req.user,
          env: process.env,
        }) : null;
      res.status(200).json({
        environment: "DEV",
        identityMatched: true,
        independentProvider: "google",
        liveOwnerIdentityFieldsRechecked: true,
        commandBoundConsentVerified: false,
        // Explicit B001-06 single Owner readiness: the preflight above has
        // checked real Google getUser + the unique active Super Admin profile.
        // This is NOT a command-bound OTP, OpenClaw review receipt, or approval.
        b00106SingleOwner: {
          policy: "CST_DEV_B00106_SINGLE_OWNER_OPENCLAW_REVIEW_V1",
          providerAndActiveOwnerMatched: true,
          ownerEmailMatchedToCurrentDbProfile: true,
          smtpSendingEnabled: false,
          httpCsrfChallenge: b00106HttpCsrfChallenge,
          openclawReviewProvenanceAuthenticated: false,
          purposeSpecificOtpVerified: false,
          durableOtpAttemptVerified: false,
          approvalEventRecorded: false,
          grantsClaim: false,
          grantsAck: false,
          releaseDecision: "NO_GO_B00106_SINGLE_OWNER_CONSENT_NOT_BOUND",
        },
        // A provider identity is NOT command-bound consent.
        operatorApprovalRecorded: false,
        issuerPermitted: false, dispatchPermitted: false,
        remaining: ["SIGNED_COMMAND_BOUND_APPROVAL", "IMMUTABLE_NONCE",
          "SCOPED_DB_ISSUER", "GRANT_LEASE_FENCING", "NATIVE_ATTESTATION"],
      });
    } catch (err) {
      logger.warn({ code: "GPT02_IDENTITY_PREFLIGHT_UNAVAILABLE" },
        "GPT02 operator preflight failed closed");
      res.status(503).json({ error: "IDENTITY_PREFLIGHT_UNAVAILABLE" });
    }
  });

// ─── POST /auth/logout ─────────────────────────────────────────────────────────

// Reuse the same authenticated Supabase Google and unique-current-Owner
// checks as /operator-identity-preflight. This is one live provider callback,
// NOT a browser-supplied Owner identity or permission to issue OTP.
async function verifyB00106HttpOwner({ req, googleAccessToken, identityScope }: {
  req: Request; googleAccessToken: string;
  identityScope?: "ISSUE1947_PHASE0_PRECONSENT" | "B00106_RECOVERY" | "B00106_SUCCESSOR" | "B00106_RECOVERY_PLAN";
}): Promise<{ user: AuthUser; sessionToken: string; verifiedGoogleOwner: true;
  verifiedOwnerEmail: string;
  googleIdentityProof: { verifiedGoogleOwner: true; googleSubjectId: string;
    googleVerifiedAtMs: number } }> {
  const identityEnabled = identityScope === "ISSUE1947_PHASE0_PRECONSENT"
    ? process.env.ISSUE1947_PHASE0_PRECONSENT_ENABLED === "true"
    : identityScope === "B00106_RECOVERY_PLAN" ? planConfigured(process.env)
    : identityScope === "B00106_RECOVERY" ? isB00106RecoveryLiveEnabled()
    : identityScope === "B00106_SUCCESSOR" ? isB00106SuccessorLiveEnabled()
    : (process.env.B00106_OWNER_IDENTITY_OTP_ENABLED === "true" ||
        (process.env.B00106_OWNER_OTP_ISSUE_ENABLED === "true" &&
         process.env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED === "true"));
  if (isProduction || process.env.APP_ENV !== "development" ||
      !identityEnabled ||
      !req.user || req.user.role !== "super_admin" ||
      !hasRecentVerifiedGpt02DevGoogleOperator(req.user)) {
    throw new Error("B00106_VERIFIED_OWNER_REQUIRED");
  }
  if (typeof googleAccessToken !== "string" ||
      googleAccessToken.length < 20 || googleAccessToken.length > 8192)
    throw new Error("B00106_PROVIDER_ACCESS_TOKEN_REQUIRED");
  const { supabaseUrl, publishableKey } = getSupabaseAuthConfig();
  if (!supabaseUrl || !publishableKey)
    throw new Error("B00106_GOOGLE_PROVIDER_UNAVAILABLE");
  const supabase = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false,
      detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getUser(googleAccessToken);
  const googleUser = data.user;
  const normalizedEmail = googleUser?.email?.trim().toLowerCase();
  const providers = googleUser?.app_metadata?.providers;
  const hasGoogleIdentity = googleUser?.app_metadata?.provider === "google" ||
    (Array.isArray(providers) && providers.includes("google")) ||
    googleUser?.identities?.some(x => x.provider === "google") === true;
  if (error || !googleUser || !normalizedEmail ||
      !googleUser.email_confirmed_at || !hasGoogleIdentity)
    throw new Error("B00106_GOOGLE_PROVIDER_REJECTED");
  // Use the same canonical app_metadata account pin and current DB
  // match as the DEV Google login. Unpinned duplicate emails are rejected;
  // never pick the first row or infer authorization from email alone.
  const activeOwner = await readB00106CanonicalCurrentOwner({
    verifiedGoogleEmail: normalizedEmail,
    providerAppMetadata: googleUser.app_metadata,
    signedAppUser: req.user,
  });
  if (!activeOwner)
    throw new Error("B00106_CANONICAL_ACTIVE_OWNER_REQUIRED");
  const googleJwt = jwt.decode(googleAccessToken);
  const methods = googleJwt && typeof googleJwt === "object"
    ? googleJwt.amr : undefined;
  const verifiedGoogleAt = recentGoogleOAuthEvidenceAt(
    methods, googleUser.identities, providers, Date.now(),
    googleUser.last_sign_in_at,
  );
  if (typeof verifiedGoogleAt !== "number" ||
      !Number.isSafeInteger(verifiedGoogleAt))
    throw new Error("B00106_FRESH_GOOGLE_STEPUP_REQUIRED");
  // Both reuse existing validators and require fresh signed app JWT,
  // provider identity, current active Super Admin and canonical email.
  inspectB00106V2LiveOwnerIdentity({
    signedAppUser: req.user, liveSupabaseUser: googleUser,
    activeDbUser: activeOwner, verifiedGoogleAt,
  });
  const mail = bindB00106OwnerMailRecipient({
    signedAppUser: req.user, liveSupabaseUser: googleUser,
    activeDbUser: activeOwner, verifiedGoogleAt,
  });
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ") || authorization.length < 55)
    throw new Error("B00106_SIGNED_APP_BEARER_REQUIRED");
  return { user: req.user, sessionToken: authorization.slice(7),
    verifiedGoogleOwner: true, verifiedOwnerEmail: mail.verifiedOwnerEmail,
    googleIdentityProof: { verifiedGoogleOwner: true,
      googleSubjectId: googleUser.id, googleVerifiedAtMs: verifiedGoogleAt } };
}

// Plan-only, distinct from all OTP decisions. No provider fields in the response.
export function registerRecoveryPlan(router: IRouter): void {
  attachRecoveryPlanRoutes(router, async (req, googleAccessToken) => {
    const identity = await verifyB00106HttpOwner({req, googleAccessToken,
      identityScope: "B00106_RECOVERY_PLAN"});
    return identity.user;
  });
}
registerRecoveryPlan(router);

// ISSUE1947 Phase-0 PRE-ACTIVATION consent: this route belongs to the
// already-live Hub DEV, not the Phase-0 candidate. Its own purpose-scoped
// OTP/receipt has NO B001-06 approval, SQL, worker or deployment authority.
// Default OFF; existing signed app JWT and fresh independent Google
// provider/current canonical Super Admin identity are both required.
const issue1947Preconsent=createIssue1947Phase0PreconsentHandlers({
  verifyOwner:({req,googleAccessToken})=>verifyB00106HttpOwner({
    req,googleAccessToken,identityScope:"ISSUE1947_PHASE0_PRECONSENT"
  }),
  getPorts:()=>createIssue1947Phase0PreconsentRuntimePorts(),
});
router.get("/auth/issue1947/phase0-preconsent/status",requireAuth,
  issue1947Preconsent.status);
router.post("/auth/issue1947/phase0-preconsent/issue",requireAuth,
  issue1947Preconsent.issue);
router.post("/auth/issue1947/phase0-preconsent/confirm",requireAuth,
  issue1947Preconsent.confirm);

// Disable only the historical OTP routes during explicitly requested successor mode.
// Their underlying scoped TLS/SMTP ports are reused by the new action.
for (const path of ["/auth/gpt02/b00106-owner-identity-otp","/auth/gpt02/b00106-owner-otp","/auth/gpt02/b00106-recovery-otp"]) {
 router.use(path,(req,res,next)=>{if(successorReleaseRequested()){res.status(404).json({error:"B00106_LEGACY_OTP_RETIRED",ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false});return;}next();});
}

// DEV-only Owner identity OTP. Separate from legacy command approval OTP.
// No HMAC review, consent, event13, approval evidence or worker adapters.
const b00106IdentityOtp = createB00106OwnerIdentityOnlyOtpHandlers({
  getPorts: () => createB00106OwnerIdentityRuntimePorts(),
  verifyOwner: verifyB00106HttpOwner,
});
router.get("/auth/gpt02/b00106-owner-identity-otp/status", requireAuth,
  b00106IdentityOtp.status);
router.post("/auth/gpt02/b00106-owner-identity-otp/issue", requireAuth,
  b00106IdentityOtp.issue);
router.post("/auth/gpt02/b00106-owner-identity-otp/confirm", requireAuth,
  b00106IdentityOtp.confirm);

// B001-06 read-only status uses the EXISTING JWT and server-owned port factory,
// without changing the SHA-pinned source-only issue/confirm router or issuing OTP.
router.get("/auth/gpt02/b00106-owner-otp/status", requireAuth,
  createB00106OwnerOtpStatusHandler({
    getPorts: () => createB00106OwnerRuntimePorts(),
  }));

// B001-06 staged: real DEV server ports, no process/DB/email side effects at mount.
// Default OFF returns 404. Missing any protected credential or role returns 503.
// Unverified Owner, OpenClaw, DB or SMTP fail closed; no approval/claim/ACK.
router.use("/auth/gpt02/b00106-owner-otp",
  createB00106OwnerOtpHttpRouter({ requireAuth,
    verifyOwner: verifyB00106HttpOwner,
    ...createB00106OwnerRuntimePorts() }));

// DEV recovery consent: default OFF and tied to the immutable image build SHA.
const b00106RecoveryOtp=createB00106RecoveryOtpHandlers({
  getPorts:()=>createB00106RecoveryRuntimePorts(),
  verifyOwner:({req,googleAccessToken})=>verifyB00106HttpOwner({
    req,googleAccessToken,identityScope:"B00106_RECOVERY"
  }),
});
router.get("/auth/gpt02/b00106-recovery-otp/status",requireAuth,b00106RecoveryOtp.status);
router.post("/auth/gpt02/b00106-recovery-otp/issue",requireAuth,b00106RecoveryOtp.issue);
router.post("/auth/gpt02/b00106-recovery-otp/confirm",requireAuth,b00106RecoveryOtp.confirm);

// Separate successor action. Same verified Google Owner/SMTP/ledger ports,
// exact reviewed image and protected host checkpoint; default OFF.
const b00106SuccessorOtp=createB00106SuccessorOtpHandlers({
  getPorts:()=>createB00106SuccessorRuntimePorts(),
  verifyOwner:({req,googleAccessToken})=>verifyB00106HttpOwner({
    req,googleAccessToken,identityScope:"B00106_SUCCESSOR"
  }),
});
router.get("/auth/gpt02/b00106-successor-otp/status",requireAuth,b00106SuccessorOtp.status);
router.post("/auth/gpt02/b00106-successor-otp/issue",requireAuth,b00106SuccessorOtp.issue);
router.post("/auth/gpt02/b00106-successor-otp/confirm",requireAuth,b00106SuccessorOtp.confirm);

router.post("/auth/logout", (_req: Request, res: Response): void => {
  res.json({ message: "Logged out. Please clear your token on the client." });
});

// DEV-only, read-only assessment of the *existing signed application session*.
// Never reads browser storage, accepts raw provider tokens, mints new JWTs,
// refreshes credentials, creates approvals, or initiates any GPT02 command.
// This proves only the app JWT's existing recent-Google claim, not a new
// independent Supabase OAuth event or command-bound consent.
router.get("/auth/gpt02/operator-session-readiness", requireAuth,
  (req: Request, res: Response): void => {
    res.setHeader("Cache-Control", "no-store");
    if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development") {
      res.sendStatus(404);
      return;
    }
    if (req.user?.role !== "super_admin") {
      res.status(403).json({error:"SUPER_ADMIN_REQUIRED",readOnly:true,
        operatorApprovalRecorded:false,dispatchPermitted:false});
      return;
    }
    const googleProofFresh=hasRecentVerifiedGpt02DevGoogleOperator(req.user);
    const googleProofStatus=classifyExistingGpt02GoogleAppSession(req.user);
    res.json({
      googleProofFresh,
      googleProofStatus,
      requiresFreshGoogleLogin: !googleProofFresh,
      proofSource: "signed_app_session",
      readOnly: true,
      operatorApprovalRecorded: false,
      commandBoundConsentVerified: false,
      issuerLeaseGranted: false,
      dispatchPermitted: false,
      resumePermitted: false,
      statusChanged: false,
    });
  });

// ───────────────────────────────────────────────────────────────────────────────

// ─── GET /auth/me ──────────────────────────────────────────────────────────────

router.get("/auth/me", requireAuth, async (req: Request, res: Response): Promise<void> => {
  if (process.env.NODE_ENV === "production") {
    const now = new Date().toISOString();
    res.json({
      id: req.user!.id,
      companyId: req.user!.companyId,
      name: req.user!.name,
      email: req.user!.email,
      role: req.user!.role,
      division: null,
      phone: null,
      isActive: true,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.user!.id))
    .limit(1);

  if (!user) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json(safeUser(user));
});

// ─── PATCH /auth/password ──────────────────────────────────────────────────────

router.patch("/auth/password", requireAuth, async (req: Request, res: Response): Promise<void> => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string; newPassword?: string;
  };

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "currentPassword and newPassword are required" });
    return;
  }
  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" });
    return;
  }

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, req.user!.id))
    .limit(1);

  if (!user) { res.status(404).json({ error: "User not found" }); return; }

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) { res.status(401).json({ error: "Current password is incorrect" }); return; }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await db.update(usersTable).set({ passwordHash }).where(eq(usersTable.id, user.id));

  res.json({ message: "Password updated successfully" });
});

// ─── GET /auth/users ───────────────────────────────────────────────────────────

router.get(
  "/auth/users",
  requireAuth,
  requireRole("company_admin", "super_admin"),
  async (_req: Request, res: Response): Promise<void> => {
    const rows = await db
      .select()
      .from(usersTable)
      .orderBy(asc(usersTable.name));
    res.json(rows.map(safeUser));
  },
);

// ─── POST /auth/users/:id/reset-password ──────────────────────────────────────

router.post(
  "/auth/users/:id/reset-password",
  requireAuth,
  requireRole("company_admin", "super_admin"),
  async (req: Request, res: Response): Promise<void> => {
    const rawId = req.params.id as string;
    const [target] = await db.select().from(usersTable)
      .where(eq(usersTable.id, rawId as unknown as number)).limit(1);

    const { newPassword } = req.body as { newPassword?: string };
    if (!target) { res.status(404).json({ error: "User not found" }); return; }

    // Non-super_admin can only reset passwords within their company
    if (req.user!.role !== "super_admin" && target.companyId !== req.user!.companyId) {
      res.status(403).json({ error: "Cannot reset password for users from another company" });
      return;
    }

    // If no password provided, auto-generate a memorable temp password
    const tempPassword = newPassword && newPassword.length >= 8
      ? newPassword
      : crypto.randomBytes(3).toString("hex").toUpperCase() + "-" + crypto.randomBytes(3).toString("hex");

    if (tempPassword.length < 8) {
      res.status(400).json({ error: "Password baru minimal 8 karakter" });
      return;
    }

    const passwordHash = await bcrypt.hash(tempPassword, 12);
    await db.update(usersTable).set({ passwordHash, updatedAt: new Date() }).where(eq(usersTable.id, rawId as unknown as number));

    logger.info({ resetBy: req.user!.id, targetUserId: rawId }, "Password reset by admin");

    res.json({
      message: "Password berhasil direset",
      tempPassword: newPassword ? undefined : tempPassword,
    });
  },
);

// ─── POST /auth/users ──────────────────────────────────────────────────────────

router.post(
  "/auth/users",
  requireAuth,
  requireRole("company_admin", "super_admin"),
  async (req: Request, res: Response): Promise<void> => {
    const { name, email, password, role, division, phone, companyId } = req.body as {
      name?: string; email?: string; password?: string; role?: string;
      division?: string; phone?: string; companyId?: string;
    };

    if (!name || !email || !password) {
      res.status(400).json({ error: "name, email, and password are required" });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: "Password must be at least 8 characters" });
      return;
    }

    const validRole = role && USER_ROLES.includes(role as UserRole) ? role as UserRole : "staff";

    // company_admin cannot create super_admin or another company_admin
    if (req.user!.role === "company_admin" && (validRole === "super_admin" || validRole === "company_admin")) {
      res.status(403).json({ error: "company_admin cannot create super_admin or company_admin roles" });
      return;
    }

    const assignedCompanyId = req.user!.role === "super_admin"
      ? (companyId ?? req.user!.companyId)
      : req.user!.companyId;

    const existing = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, email.toLowerCase().trim()))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: "Email already in use" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const [user] = await db.insert(usersTable).values({
      name, email: email.toLowerCase().trim(), passwordHash,
      role: validRole, division, phone, companyId: assignedCompanyId, isActive: true,
    }).returning();

    logger.info({ createdBy: req.user!.id, newUserId: user.id, role: validRole }, "User created");
    res.status(201).json(safeUser(user));
  },
);

// ─── PATCH /auth/users/:id ─────────────────────────────────────────────────────

router.patch(
  "/auth/users/:id",
  requireAuth,
  requireRole("company_admin", "super_admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid user ID" }); return; }

    const { name, role, division, phone, isActive } = req.body as {
      name?: string; role?: string; division?: string; phone?: string; isActive?: boolean;
    };

    const [existing] = await db.select().from(usersTable).where(eq(usersTable.id, id)).limit(1);
    if (!existing) { res.status(404).json({ error: "User not found" }); return; }

    // Non-super_admin can only manage users in their company
    if (req.user!.role !== "super_admin" && existing.companyId !== req.user!.companyId) {
      res.status(403).json({ error: "Cannot modify users from another company" });
      return;
    }

    const validRole = role && USER_ROLES.includes(role as UserRole) ? role as UserRole : undefined;
    if (req.user!.role === "company_admin" && validRole && ["super_admin", "company_admin"].includes(validRole)) {
      res.status(403).json({ error: "company_admin cannot assign super_admin or company_admin roles" });
      return;
    }

    const updates: Partial<typeof existing> = {};
    if (name) updates.name = name;
    if (validRole) updates.role = validRole;
    if (division !== undefined) updates.division = division;
    if (phone !== undefined) updates.phone = phone;
    if (typeof isActive === "boolean") updates.isActive = isActive;

    const [updated] = await db.update(usersTable).set(updates).where(eq(usersTable.id, id)).returning();
    res.json(safeUser(updated));
  },
);

// ─── DELETE /auth/users/:id ────────────────────────────────────────────────────

router.delete(
  "/auth/users/:id",
  requireAuth,
  requireRole("super_admin"),
  async (req: Request, res: Response): Promise<void> => {
    const id = Number(req.params.id);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid user ID" }); return; }
    if (id === req.user!.id) { res.status(400).json({ error: "Cannot delete your own account" }); return; }

    const [deleted] = await db.delete(usersTable).where(eq(usersTable.id, id)).returning();
    if (!deleted) { res.status(404).json({ error: "User not found" }); return; }

    logger.info({ deletedBy: req.user!.id, deletedUserId: id }, "User deleted");
    res.sendStatus(204);
  },
);

// ─── Helper ────────────────────────────────────────────────────────────────────

function safeUser(user: typeof usersTable.$inferSelect) {
  const { passwordHash: _pw, ...safe } = user;
  return {
    ...safe,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

export default router;
