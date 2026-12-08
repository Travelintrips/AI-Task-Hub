import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
test('new consent override contains ONLY explicit DEV OTP and confirmed consent flags',()=>{
 const src=read('deploy/hostinger/docker-compose.development.b00106-consent.yml');
 assert.match(src,/B00106_OWNER_OTP_ISSUE_ENABLED: "true"/);
 assert.match(src,/B00106_OWNER_OTP_HTTP_BINDING_ENABLED: "true"/);
 assert.match(src,/B00106_CONFIRMED_CONSENT_STAGE_ENABLED: "true"/);
 assert.match(src,/AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED: "false"/);
 for(const forbidden of ['password:', 'secret:', 'OPENAI_API_KEY',
  'worker:','production:','DISPATCH_ENABLED','ACK_ENABLED','read_only: false'])
  assert.ok(!src.includes(forbidden),forbidden);
});
test('deployment runs existing OFF preflight first and new consent-only admission BEFORE build',()=>{
 const src=read('deploy/hostinger/deploy.sh').replace(/\r\n/g,'\n');
 const old=src.indexOf('python3 -B scripts/dev/b00106-existing-runtime-staging-preflight.py');
 const optin=src.indexOf('B00106_OWNER_CONSENT_ACTIVATION_ENABLED:-false');
 const newCheck=src.indexOf('python3 -B scripts/dev/b00106-owner-consent-activation-preflight.py');
 const build=src.indexOf('docker compose \\\n  --env-file');
 assert.ok(old>0&&optin>old&&newCheck>optin&&build>newCheck);
 const guarded=src.slice(optin,newCheck);
 assert.match(guarded,/B00106_OWNER_RUNTIME_STAGING_ENABLED:-false/);
 assert.match(guarded,/B00106_OWNER_REVIEW_MOUNT_ENABLED:-false/);
 assert.match(src.slice(optin-90,optin),/\$TARGET" = "development"/);
 assert.doesNotMatch(guarded,/chmod |chown |docker exec|ALTER ROLE|touch |sudo /);
});
test('default OFF examples and existing policy remain unchanged for PROD',()=>{
 const dev=read('deploy/hostinger/compose.development.env.example');
 const prod=read('deploy/hostinger/compose.production.env.example');
 const old=read('scripts/dev/b00106-existing-runtime-staging-preflight.py');
 assert.match(dev,/^B00106_OWNER_CONSENT_ACTIVATION_ENABLED=false$/m);
 assert.ok(!prod.includes('B00106_OWNER_CONSENT_ACTIVATION_ENABLED'));
 assert.ok(!prod.includes('b00106-consent'));
 assert.match(old,/DEV_FEATURE_FLAG_MUST_REMAIN_OFF/);
 assert.match(old,/STAGE_CONSENT_MUST_BE_OFF/);
});
