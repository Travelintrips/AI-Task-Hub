import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

export const BEFORE = "3dfc40cbc77580b4e49548830eb4f91c8a97a35ef70c8440508790bf2ad08b45";
export const AFTER = "114637e53e5110ce962439677c94b6b5383518884d076493bc0ccc8f136720be";
export const DEV_VHOST = "/etc/nginx/sites-enabled/dev-ai-task.cstlogistic.co.id";
const host = "dev-ai-task.cstlogistic.co.id";
export const routes = ["/api/auth/google", "/api/auth/gpt02/operator-session-readiness", "/api/auth/me"];
const oldTarget = "proxy_pass http://127.0.0.1:18499;";
const newTarget = "proxy_pass http://127.0.0.1:18181;";
const sha = s => createHash("sha256").update(s).digest("hex");

// Pure byte-preserving transformation. No reload, network, credentials or
// production path. Both complete live hashes are pinned in the approved PR.
export function renderAuthRoutes(text, before = BEFORE, after = AFTER) {
  if (sha(text) !== before || !text.startsWith("server {\n    server_name "+host+";\n"))
    throw new Error("DEV_AUTH_ROUTE_BASELINE_DRIFT");
  let result = text;
  for (const route of routes) {
    const pattern = new RegExp("^    location = "+route+" \\{\\n(?:(?!^    \\}).)*?^    \\}", "gms");
    const matches = [...result.matchAll(pattern)];
    if (matches.length !== 1 || matches[0][0].split(oldTarget).length !== 2)
      throw new Error("DEV_AUTH_ROUTE_NOT_EXACT");
    result = result.slice(0, matches[0].index)+matches[0][0].replace(oldTarget,newTarget)+result.slice(matches[0].index+matches[0][0].length);
  }
  if (sha(result) !== after || result.length !== text.length)
    throw new Error("DEV_AUTH_ROUTE_OUTPUT_DRIFT");
  return result;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  // Only renders a new staging file. The separately reviewed release operator
  // must verify exact deployed SHA, pinned TLS, worker HOLD and nginx -t.
  const [input, output, ...rest] = process.argv.slice(2);
  if (input !== DEV_VHOST || !/^\/etc\/ai-task\/dev-independent-release\/release-[a-f0-9]{40}\/nginx-auth-candidate\.conf$/.test(output??"") || rest.length)
    throw new Error("DEV_AUTH_ROUTE_STAGE_ONLY");
  const text=readFileSync(input,"utf8");
  writeFileSync(output,renderAuthRoutes(text),{flag:"wx",mode:0o600});
  console.log("DEV_AUTH_ROUTE_CANDIDATE_READY");
}
