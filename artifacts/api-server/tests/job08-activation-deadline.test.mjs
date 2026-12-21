import test from "node:test";
import assert from "node:assert/strict";
import { activationDeadlineValid } from "../src/lib/job08-isolated-contract.mjs";
const now=Date.parse("2026-12-21T10:00:00.000Z");
const env=delta=>({JOB08_DEV_ACTIVATION_EXPIRES_AT:new Date(now+delta).toISOString()});
test("activation deadline must be present, canonical UTC, future, at most 15 minutes",()=>{
  assert.equal(activationDeadlineValid(env(900000),now),true);
  assert.equal(activationDeadlineValid(env(900001),now),false);
  assert.equal(activationDeadlineValid(env(0),now),false);
  assert.equal(activationDeadlineValid(env(-1),now),false);
  assert.equal(activationDeadlineValid({},now),false);
  assert.equal(activationDeadlineValid({JOB08_DEV_ACTIVATION_EXPIRES_AT:"2026-12-21T10:01:00Z"},now),false);
});
