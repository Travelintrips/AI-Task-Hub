import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=readFileSync(new URL('../pages/b00106-owner-otp.tsx',import.meta.url),'utf8');

test('identity and command consent must be explicitly different Owner actions',()=>{
  assert.match(page,/type Mode = "identity" \| "consent"/);
  assert.match(page,/Persetujuan pekerjaan B001-06/);
  assert.match(page,/Verifikasi identitas saja/);
  assert.match(page,/mode === "identity" \? getB00106OwnerIdentityOtpStatus : getB00106OwnerOtpStatus/);
  assert.match(page,/issueB00106IdentityOnlyOtpFromFreshGoogle/);
  assert.match(page,/issueB00106OwnerOtpFromFreshGoogle/);
  assert.match(page,/confirmB00106IdentityOnlyOtpFromFreshGoogle/);
  assert.match(page,/confirmB00106OwnerOtpFromFreshGoogle/);
});
test('command approval cannot be sent without server readiness and explicit OTP confirmation',()=>{
  assert.match(page,/status !== "configured" \|\| secondsRemaining < 100/);
  assert.match(page,/await assertIdentityReadyNow\(token\)/);
  assert.match(page,/if \(!approval\) throw new Error/);
  assert.match(page,/setVerified\(true\)/);
  assert.match(page,/Claim, worker, ACK, event13 dan PROD tetap NO_GO/);
  assert.doesNotMatch(page,/localStorage\.setItem\(/);
});
test('Google step-up may precede short-lived review without issuing a command OTP',()=>{
  assert.match(page,/stageB00106OtpStepup/);
  assert.match(page,/MODE_KEY/);
  assert.match(page,/mode === "consent" && status === "disabled"/);
  assert.match(page,/Periksa kesiapan persetujuan lagi/);
  assert.match(page,/disabled=\{busy \|\| status !== "configured" \|\| secondsRemaining < 100\}/);
});

test('already selected Owner mode cannot reset readiness into permanent checking',()=>{
  // Clicking a selected mode previously set status=checking with no mode
  // transition, so the readiness effect never re-ran.
  assert.match(page,/variant=\{mode === "identity" \? "default" : "outline"\}\s*disabled=\{busy \|\| flow\.phase !== "idle" \|\| mode === "identity"\}/);
  assert.match(page,/variant=\{mode === "consent" \? "default" : "outline"\}\s*disabled=\{busy \|\| flow\.phase !== "idle" \|\| mode === "consent"\}/);
  assert.match(page,/\[isLoading, owner, devHost, user\?\.id, mode, refreshKey\]/);
  assert.match(page,/setRefreshKey\(v => v \+ 1\)/);
});


test('normal Owner navigation exposes the existing successor OTP, not an extra identity OTP',()=>{
  const owner=readFileSync(new URL('../components/b00106-owner-solution.tsx',import.meta.url),'utf8');
  assert.match(owner,/href="\/gpt02\/b00106-owner-otp\?action=successor"/);
  const panel=owner.split('<details className="border-t pt-3 text-sm">')[0];
  assert.doesNotMatch(panel,/action=identity/);
  assert.match(owner,/action=identity/);
  assert.match(page,/aria-label="Tiga tahap persetujuan B001-06"/);
  const main=page.split('<details className="border-t pt-3 text-sm">')[0];
  assert.match(main,/Persetujuan Owner B001-06/);
  assert.doesNotMatch(main,/Verifikasi identitas saja<\/Button>/);
  assert.match(page,/sessionStorage\.setItem\(MODE_KEY, mode\);\s*stageB00106OtpStepup/);
  assert.match(page,/action==="identity"\|\|action==="consent"/);
  assert.match(page,/setVerified\(false\); setPriorConsent\(null\)/);
  assert.match(page,/successorReserved===true/);
  assert.match(page,/OTP sudah dikonfirmasi[\s\S]*Jangan meminta kode baru/);
});
