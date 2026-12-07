import { Router, type IRouter } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { GetIssue1968ReleaseReadinessResponse } from "@workspace/api-zod";
import {
  canReadIssue1968Release,
  issue1968ReadOnlyPacket,
} from "../lib/issue1968-release-readiness";

const router: IRouter = Router();

/** Only a status/readiness view for existing CST-DEV Google Super Admin.
 * An authenticated GET is NOT a signed Owner release approval.
 * No mutation methods, OTP, database writes or side effects are registered.
 */
router.get(
  "/system/issue1968-release-readiness",
  requireAuth,
  requireRole("super_admin"),
  (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (process.env.APP_ENV !== "development" ||
        process.env.CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED !== "true") {
      res.sendStatus(404); return;
    }
    if (!canReadIssue1968Release(req.user, process.env)) {
      res.status(403).json({ error: "RECENT_VERIFIED_GOOGLE_SUPER_ADMIN_REQUIRED" });
      return;
    }
    res.status(200).json(GetIssue1968ReleaseReadinessResponse.parse(issue1968ReadOnlyPacket()));
  },
);

export default router;
