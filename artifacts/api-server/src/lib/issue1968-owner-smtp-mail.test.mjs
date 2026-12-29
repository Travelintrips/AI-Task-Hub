import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {
  ISSUE1968_OWNER_MAIL_SUBJECT as SUBJECT,
  createIssue1968OwnerMailPort as create
} from './issue1968-owner-smtp-mail.mjs';
import {
  issueIssue1968OwnerOtp, ISSUE1968_OWNER_OTP_SCOPE
} from './issue1968-owner-otp-contract.mjs';

process.env.NODE_ENV = 'test';
process.env.APP_ENV = 'development';
const email = 'owner@invalid.example';
const env = () => ({
  APP_ENV: 'development', NODE_ENV: 'development',
  CST_DEV_ISSUE1968_OWNER_OTP_ENABLED: 'true',
  CST_DEV_ISSUE1968_OWNER_SMTP_ENABLED: 'true',
  SMTP_HOST: 'smtp.hostinger.com', SMTP_PORT: '465',
  SMTP_USER: 'noreply@invalid.example',
  SMTP_FROM: 'noreply@invalid.example', SMTP_PASS: 'FAKE_TEST_ONLY'
});
const message = () => ({
  to: email, subject: SUBJECT, text: 'Kode persetujuan DEV #1968: 00001234'
});
function fakeTransport(sent, result = {accepted: [email], rejected: []}) {
  return config => {
    assert.equal(config.host, 'smtp.hostinger.com');
    assert.equal(config.port, 465);
    assert.equal(config.secure, true);
    assert.equal(config.tls.rejectUnauthorized, true);
    assert.equal(config.tls.minVersion, 'TLSv1.2');
    assert.equal(config.pool, false);
    return {
      sendMail: async m => { sent.push(m); return result; },
      close: () => {}
    };
  };
}
async function denied(factory, re) {
  await assert.rejects(factory, re);
}

test('mail adapter default OFF without OTP or SMTP enable flag', async () => {
  for (const key of ['CST_DEV_ISSUE1968_OWNER_OTP_ENABLED',
    'CST_DEV_ISSUE1968_OWNER_SMTP_ENABLED']) {
    const e = env(); delete e[key];
    await denied(() => create({env:e,verifiedOwnerEmail:email}),
      /ISSUE1968_OWNER_MAIL_DEFAULT_OFF/);
  }
});
test('mail adapter refuses production on either environment dimension', async () => {
  for (const key of ['NODE_ENV','APP_ENV']) {
    const e=env(); e[key]='production';
    await denied(() => create({env:e,verifiedOwnerEmail:email}),
      /ISSUE1968_OWNER_MAIL_DEFAULT_OFF/);
  }
});
test('mail adapter refuses unverified, uppercase or malformed recipient', async () => {
  for (const recipient of [undefined, 'OWNER@invalid.example',
    'owner@invalid.example ', 'evil@example.com,owner@example.com']) {
    await denied(() => create({env:env(),verifiedOwnerEmail:recipient}),
      /ISSUE1968_OWNER_MAIL_SERVER_VERIFIED_OWNER_EMAIL_REQUIRED/);
  }
});
test('reuse Hostinger SMTP config, do not accept insecure drift', async () => {
  for (const [key, value] of [
    ['SMTP_HOST','evil.test'],['SMTP_PORT','25'],
    ['SMTP_USER','OWNER@example.com'],['SMTP_FROM','other@invalid.example'],
    ['SMTP_PASS','']]) {
    const e=env();e[key]=value;
    await denied(() => create({env:e,verifiedOwnerEmail:email}),
      /ISSUE1968_OWNER_MAIL_EXISTING_HOSTINGER_SMTP_REQUIRED/);
  }
});
test('test transport injection is prohibited outside a test process', async () => {
  const before=process.env.NODE_ENV;
  process.env.NODE_ENV='development';
  try {
    await denied(() => create({
      env:env(),verifiedOwnerEmail:email,
      createTransport:fakeTransport([])
    }),/ISSUE1968_OWNER_MAIL_TEST_TRANSPORT_INJECTION_FORBIDDEN/);
  } finally { process.env.NODE_ENV=before; }
});
test('wrong issue OTP subject, recipient, fields and text are all denied', async () => {
  const sent=[];
  const port=await create({env:env(),verifiedOwnerEmail:email,
    createTransport:fakeTransport(sent)});
  const variants=[
    {...message(),subject:'Persetujuan B001-06 CST-DEV'},
    {...message(),text:'Kode B001-06: 00001234'},
    {...message(),to:'other@invalid.example'},
    {...message(),text:'Kode persetujuan DEV #1968: 1234'},
    {...message(),bcc:'attacker@invalid.example'},
    null
  ];
  for (const candidate of variants)
    assert.deepEqual(await port(candidate),{ok:false});
  assert.equal(sent.length,0);
  assert.deepEqual(await port(message()),{ok:true});
  assert.equal(sent.length,1);
});
test('one-shot port cannot resend even with same exact OTP', async () => {
  const sent=[];
  const port=await create({env:env(),verifiedOwnerEmail:email,
    createTransport:fakeTransport(sent)});
  assert.deepEqual(await port(message()),{ok:true});
  assert.deepEqual(await port(message()),{ok:false});
  assert.equal(sent.length,1);
});
test('SMTP rejection or delivery exception fails closed; no retry', async () => {
  for (const result of [
    {accepted:[],rejected:[email]},
    {accepted:[email,'other@invalid.example'],rejected:[]},
    {accepted:['other@invalid.example'],rejected:[]}
  ]) {
    const sent=[];
    const port=await create({env:env(),verifiedOwnerEmail:email,
      createTransport:fakeTransport(sent,result)});
    assert.deepEqual(await port(message()),{ok:false});
    assert.deepEqual(await port(message()),{ok:false});
    assert.equal(sent.length,1);
  }
  let count=0;
  const port=await create({env:env(),verifiedOwnerEmail:email,
    createTransport:() => ({sendMail: async() => {count++;throw Error('offline fail');}})});
  assert.deepEqual(await port(message()),{ok:false});
  assert.equal(count,1);
});
test('isolated Owner OTP core can use scoped synthetic SMTP with NO_GO result', async () => {
  const sent=[];
  const issuedAt=Date.parse('2026-12-07T12:00:00.000Z');
  const uid='11111111-1111-4111-8111-111111111111';
  const port=await create({env:env(),verifiedOwnerEmail:email,
    createTransport:fakeTransport(sent)});
  const result=await issueIssue1968OwnerOtp({
    owner:{role:'super_admin',authSource:'supabase_google_identity',
      providerVerifiedByServer:true,emailVerifiedByServer:true,
      authSupabaseId:uid,authSessionId:'44444444-4444-4444-8444-444444444444',
    internalUserId:7,authVerifiedAt:issuedAt-1000,email},
    sessionToken:'OFFLINE_SYNTHETIC_SESSION_'.repeat(6),
    csrfVerified:true,
    review:{authenticatedIndependentReader:true,
      reviewerDistinctFromExecutor:true,verifiedReviewSignature:true,
    reviewedSignerSourceSha:'a'.repeat(40),
      reviewedBaselineSha:ISSUE1968_OWNER_OTP_SCOPE.baselineSha,
      reviewedCandidateSha:ISSUE1968_OWNER_OTP_SCOPE.candidateSha,
      reviewedArchiveSha256:ISSUE1968_OWNER_OTP_SCOPE.archiveSha256,
      reviewReceiptSha256:'b'.repeat(64),rollbackPlanSha256:ISSUE1968_OWNER_OTP_SCOPE.rollbackPlanSha256},
    env:{...env(),CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS:uid,CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA:'a'.repeat(40)},
    nowMs:issuedAt,secretBase64url:randomBytes(32).toString('base64url'),
    reserveIssueOnce:async () => ({accepted:true,rowCount:1,persistedInScopedDevDatabase:true}),
    issueOtp:async attempt=>{
      const delivery=await port({to:email,subject:'Persetujuan rilis OpenAI Default-OFF CST-DEV #1968',
        text:'Kode persetujuan DEV #1968: 18374629'});
      const {createHash}=await import('node:crypto');
      const canonical=JSON.stringify(Object.fromEntries(Object.keys(attempt).sort().map(k=>[k,attempt[k]])));
      return {kind:'ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2',delivered:delivery.ok,
        otpAttemptSha256:createHash('sha256').update(canonical).digest('hex')};
    }
  });
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,email);
  assert.match(sent[0].text,/^Kode persetujuan DEV #1968: [0-9]{8}$/);
  assert.equal(result.kind,'ISSUE1968_OWNER_OTP_ISSUED_SOURCE_ONLY');
  assert.equal(result.ownerApprovalRecorded,false);
  assert.equal(result.releaseAuthorized,false);
  assert.equal(result.workerDispatchAuthorized,false);
  assert.equal(result.releaseDecision,'NO_GO');
});
