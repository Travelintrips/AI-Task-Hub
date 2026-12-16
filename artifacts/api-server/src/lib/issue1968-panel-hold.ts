import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

const host = "dev-ai-task.cstlogistic.co.id";
const page = "/gpt02-owner-approval/issue1968";
const disabled = new Set([
  page + "/assets/panel.js",
  page + "/assets/panel.css",
  "/api/auth/issue1968/owner-otp/status",
  "/api/auth/issue1968/owner-otp/issue",
  "/api/auth/issue1968/owner-otp/confirm",
]);
const pageHash = "9a35d71e443e802d8633ebc9bd940bbbfcb4d1e8f2695b9965d45084fbe7ce07";
const policy = "default-src 'none'; script-src 'none'; style-src 'sha256-hAZxiDIXmxg3tqJqnY6MxUTNyq+GU3nBruIb4xwDWoE='; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const unavailable = '{"status":"HOLD","otpEnabled":false,"approvalEnabled":false}';

// A static status page only. Never import or call the OTP, session or ledger services.
export function createIssue1968Hold(
  env: NodeJS.ProcessEnv,
  readPage: () => Buffer,
) {
  if (env.ISSUE1968_PANEL_HOLD_ENABLED !== "true" ||
      env.APP_ENV !== "development" || env.NODE_ENV !== "development" ||
      env.PUBLIC_APP_BASE_URL !== "https://" + host) {
    return undefined;
  }

  let html: Buffer | undefined;
  try {
    const data = readPage();
    if (createHash("sha256").update(data).digest("hex") === pageHash) {
      html = Buffer.from(data);
    }
  } catch {
    // A missing page must not take the rest of the application offline.
  }

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split("?", 1)[0] ?? "";
    if (path !== page && !disabled.has(path)) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", policy);
    const requestHost = req.headers.host?.toLowerCase();
    if (requestHost !== host && requestHost !== host + ":443") {
      res.writeHead(404);
      res.end();
      return;
    }
    if (path !== page || !html) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(req.method === "HEAD" ? undefined : unavailable);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": html.length,
    });
    res.end(req.method === "HEAD" ? undefined : html);
  };
}
