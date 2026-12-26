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
  assert.match(service,new RegExp(`Description=Task200 ${role} credential-isolated RPC service`));
  assert.match(socket,new RegExp(`Service=${unit}\\.service`));
  assert.match(service,/ConditionPathExists=\\/etc\\/gpt02-dev\\/task200-operational-release\\.approved/);
  assert.match(socket,/ConditionPathExists=\\/etc\\/gpt02-dev\\/task200-operational-release\\.approved/);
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
test("Owner and Issuer candidate units use their own Cloud KMS X509 custody",()=>{
 for(const role of ["owner","issuer"]){
  const service=readFileSync(`deploy/hostinger/task200-gpt02-prepare-${role}.service.candidate`,"utf8");
  assert.match(service,/Environment=GPT02_PREPARE_CUSTODY_MODE=cloud-kms/);
  assert.match(service,new RegExp(`LoadCredential=kms-custody\\.json:/etc/gpt02-dev/task200-${role}-kms-custody\\.json`));
  assert.match(service,new RegExp(`LoadCredential=wif-client\\.pem:/etc/gpt02-dev/task200-${role}-wif-client\\.pem`));
  assert.match(service,new RegExp(`LoadCredentialEncrypted=wif-client-key\\.pem:/etc/credstore\\.encrypted/task200-${role}-wif-client-key\\.pem`));
  assert.doesNotMatch(service,/LoadCredentialEncrypted=signing-key\\.pem:/);
 }
});
