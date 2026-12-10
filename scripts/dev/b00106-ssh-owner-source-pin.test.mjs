// Regression: signed SSH review must cover the exact OTP route source,
// not the similarly named source-only bridge. This is source-only: no model,
// database, SSH, OTP, or consent actions are performed by this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const ROOT=resolve(import.meta.dirname,'../..');
const target='artifacts/api-server/src/lib/b00106-owner-otp-http-router.mjs';
const capture=readFileSync(resolve(ROOT,'scripts/dev/b00106-ssh-review-capture-once.mjs'),'utf8');
const receiver=readFileSync(resolve(ROOT,'scripts/dev/b00106-ssh-review-receiver.mjs'),'utf8');
const expectedHash='52704cec6d658f827c00793805bd12d60e06060cc14804d3ae607c04c7a5b76c';
test('capture and VPS receiver pin identical Owner OTP source',()=>{
 assert.match(capture,/const SOURCE='artifacts\/api-server\/src\/lib\/b00106-owner-otp-http-router\.mjs'/);
 assert.ok(receiver.includes("resolve(REPO,'"+target+"')"));
 assert.ok(!capture.includes("const SOURCE='artifacts/api-server/src/lib/b00106-single-review-source-only-bridge.mjs'"));
});
test('source hash matches pinned DEV owner OTP runtime',()=>{
 const bytes=readFileSync(resolve(ROOT,target));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),expectedHash);
 const preflight=readFileSync(resolve(ROOT,'scripts/dev/b00106-existing-runtime-staging-preflight.py'),'utf8');
 assert.ok(preflight.includes('SOURCE = Path("'+target+'")'));
});
