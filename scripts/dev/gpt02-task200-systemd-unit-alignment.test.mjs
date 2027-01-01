import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {credentialDirectory} from "./gpt02-reusable-preparer/operational/role-port.mjs";
const roles={
 writer:"task200-gpt02-prepare-writer",
 owner:"task200-gpt02-prepare-owner",
 issuer:"task200-gpt02-prepare-issuer",
 grant:"task200-gpt02-prepare-grant"
};
test("Task200 service unit names match exact systemd credential directories",()=>{
 for(const [role,unit] of Object.entries(roles)){
  assert.equal(credentialDirectory(role),`/run/credentials/${unit}.service`);
  const service=readFileSync(`deploy/hostinger/${unit}.service.candidate`,"utf8");
  const socket=readFileSync(`deploy/hostinger/${unit}.socket.candidate`,"utf8");
  assert.ok(service.includes(`Description=Task200 ${role} credential-isolated RPC service`));
  assert.ok(socket.includes(`Service=${unit}.service`));
  assert.ok(service.includes("ConditionPathExists=/etc/gpt02-dev/task200-operational-release.approved"));
  assert.ok(socket.includes("ConditionPathExists=/etc/gpt02-dev/task200-operational-release.approved"));
 }
});
test("Task200 socket units remain disabled by default",()=>{
 for(const unit of Object.values(roles)){
  const socket=readFileSync(`deploy/hostinger/${unit}.socket.candidate`,"utf8");
  assert.match(socket,/Intentionally not enabled by default/);
  assert.match(socket,/DirectoryMode=0750/);
  assert.doesNotMatch(socket,/WantedBy=/);
 }
});
test("All four candidates use role-specific Secret Manager WIF input without local DSN fallback",()=>{
 for(const [role,unit] of Object.entries(roles)){
  const service=readFileSync(`deploy/hostinger/${unit}.service.candidate`,"utf8");
  const lines=service.split("\n");
  assert.deepEqual(lines.filter(x=>x.startsWith("Environment=GPT02_PREPARE_CREDENTIAL_MODE=")),["Environment=GPT02_PREPARE_CREDENTIAL_MODE=secret-manager"]);
  assert.deepEqual(lines.filter(x=>x.startsWith("Environment=GPT02_PREPARE_CUSTODY_MODE=")),["owner","issuer"].includes(role)?["Environment=GPT02_PREPARE_CUSTODY_MODE=local-pem"]:[]);
  assert.deepEqual(lines.filter(x=>/^(LoadCredential|LoadCredentialEncrypted|SetCredential|SetCredentialEncrypted)=wif-client(-key)?\.pem:/.test(x)),[
   `LoadCredential=wif-client.pem:/run/task200-wif-delivery/${role}/client.pem`,
   `LoadCredential=wif-client-key.pem:/run/task200-wif-delivery/${role}/client-key.pem`
  ]);
  assert.doesNotMatch(service,/^(?:LoadCredential|LoadCredentialEncrypted|SetCredential|SetCredentialEncrypted)=(?:dsn\.json|signing-key\.pem|kms-custody\.json):/m);
  assert.ok(lines.includes("LoadCredential=supabase-ca.pem:/etc/gpt02-dev/supabase-root-ca-2021.crt"));
  assert.ok(lines.includes("LoadCredential=signer-pins.json:/etc/gpt02-dev/task200-signer-pins.json"));
  assert.ok(lines.includes("DynamicUser=yes"));
  assert.ok(lines.includes("UMask=0077"));
  assert.ok(lines.includes("NoNewPrivileges=yes"));
  assert.ok(lines.includes("ProtectSystem=strict"));
  for(const other of Object.keys(roles).filter(x=>x!==role))assert.ok(!service.includes(`/run/task200-wif-delivery/${other}/`));
 }
});

test("all four service candidates prohibit service swap and reduce core dump exposure",()=>{
 for(const unit of Object.values(roles)){
  const service=readFileSync(`deploy/hostinger/${unit}.service.candidate`,"utf8");
  const lines=service.split("\n");
  for(const [key,value] of Object.entries({MemoryAccounting:"yes",MemorySwapMax:"0",LimitCORE:"0",CoredumpFilter:"0"})){
   assert.deepEqual(lines.filter(x=>x.startsWith(key+"=")),[key+"="+value]);
  }
  assert.ok(lines.includes("ConditionPathExists=/etc/gpt02-dev/task200-operational-release.approved"));
 }
});
