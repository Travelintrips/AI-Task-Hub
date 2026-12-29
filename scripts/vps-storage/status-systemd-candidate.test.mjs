import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const path = "deploy/hostinger/vps-storage-status.service.candidate";

test("status-only systemd candidate is isolated and has no mutation capability", async () => {
  const unit = await readFile(path, "utf8");
  for (const token of [
    "User=root",
    "Group=1000",
    "RuntimeDirectory=cst-dev-vps-storage-status",
    "RuntimeDirectoryMode=0750",
    "--allowed-uids 1000 --socket-gid 1000",
    "NoNewPrivileges=true",
    "PrivateTmp=true",
    "ProtectSystem=strict",
    "ProtectHome=true",
    "RestrictAddressFamilies=AF_UNIX",
    "CapabilityBoundingSet=CAP_CHOWN",
  ]) assert.ok(unit.includes(token), "missing " + token);
  assert.match(unit, /host-status-server\.py/);
  assert.doesNotMatch(unit, /docker|delete|prune|ExecStartPost|ExecStopPost|Postgres|DATABASE_URL/i);
  assert.match(unit, /ConditionPathIsExecutable/);
  assert.doesNotMatch(unit, /RuntimeDirectoryGroup=|ConditionFileIsExecutable/);
});
