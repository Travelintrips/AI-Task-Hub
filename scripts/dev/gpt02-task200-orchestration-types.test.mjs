import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
test("Task200 API imports have adjacent strict ESM declaration files",()=>{
 const rpc=readFileSync("scripts/dev/gpt02-reusable-preparer/operational/rpc-client.d.mts","utf8");
 const contract=readFileSync("scripts/dev/gpt02-reusable-preparer/contract.d.mts","utf8");
 assert.match(rpc,/ownerSign\(claims:Task200PrepareOnlyClaims\):Promise<OwnerSignatureEnvelope>/);
 assert.match(rpc,/issuerSign\(envelope:OwnerSignatureEnvelope\):Promise<DualSignatureEnvelope>/);
 assert.match(rpc,/issueGrant\(envelope:DualSignatureEnvelope\):Promise<GrantIssueReceipt>/);
 assert.match(contract,/canonicalPrepareOnlyClaims\(claims:PrepareOnlyClaims\):string/);
});
