import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../../',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');

test('separate DEV B00106 mount contains one root-owned review directory and is read-only',async()=>{
 const source=await read('deploy/hostinger/docker-compose.development.b00106-review.yml');
 assert.match(source,/source: \/etc\/ai-task\/b00106-owner-otp/);
 assert.match(source,/target: \/etc\/ai-task\/b00106-owner-otp/);
 assert.equal((source.match(/read_only: true/g)||[]).length,1);
 assert.equal((source.match(/type: bind/g)||[]).length,1);
 for(const forbidden of ['private-key','APP_ENV_FILE','password:','secret:',
   '/run/credentials/gpt02-dev','production','read_only: false','/etc/ai-task/production'])
  assert.equal(source.includes(forbidden),false,forbidden);
});

test('GPT02 PUBLIC trust remains completely isolated from B00106 trusted Owner review',async()=>{
 const source=await read('deploy/hostinger/docker-compose.development.trust.yml');
 assert.equal((source.match(/read_only: true/g)||[]).length,2);
 assert.equal(source.includes('/etc/ai-task'),false);
 assert.equal(source.includes('b00106'),false);
});

test('deployment includes B00106 mount only after explicit DEV opt-in and strict host root custody',async()=>{
 const source=(await read('deploy/hostinger/deploy.sh')).replace(/\r\n/g,'\n');
 const start=source.indexOf('if [ "$TARGET" = "development" ] &&\n   [ "${B00106_OWNER_REVIEW_MOUNT_ENABLED:-false}" = "true" ]');
 const end=source.indexOf('\nBUILD_ARGS=()',start);
 assert.ok(start>0&&end>start,'separate explicit DEV-only gate missing');
 const gated=source.slice(start,end);
 for(const required of [
  'docker-compose.development.b00106-review.yml',
  'B00106_REVIEW_DIR="/etc/ai-task/b00106-owner-otp"',
  'B00106_REVIEW_FILE="$B00106_REVIEW_DIR/review.json"',
  '[ ! -f "$B00106_REVIEW_FILE" ]',
  '[ -L "$B00106_REVIEW_FILE" ]',
  '0:1000:750','0:1000:640:1',
  'COMPOSE_FILES+=(-f "$B00106_REVIEW_OVERRIDE")',
  'exit 1'
 ])assert.ok(gated.includes(required),required);
 const build=source.indexOf('docker compose \\\n  --env-file');
 assert.ok(build>end,'review mount gate must precede build and container recreation');
 assert.doesNotMatch(gated,/chmod |chown |touch |mkdir |docker exec|docker run/i);
});

test('DEV opt-in defaults OFF; production compose and example are unaffected',async()=>{
 const dev=await read('deploy/hostinger/compose.development.env.example');
 const prod=await read('deploy/hostinger/compose.production.env.example');
 const base=await read('deploy/hostinger/docker-compose.yml');
 assert.match(dev,/^B00106_OWNER_REVIEW_MOUNT_ENABLED=false$/m);
 assert.equal(prod.includes('B00106_OWNER_REVIEW_MOUNT_ENABLED'),false);
 assert.equal(base.includes('b00106-owner-otp'),false);
 assert.equal(prod.includes('/etc/ai-task/b00106-owner-otp'),false);
});

test('no code change can enable B00106 OTP, claimant, worker or ACK through a compose mount',async()=>{
 const sources=[
  await read('deploy/hostinger/docker-compose.development.b00106-review.yml'),
  await read('deploy/hostinger/compose.development.env.example')
 ].join('\n');
 for(const forbidden of [
  'B00106_OWNER_OTP_ISSUE_ENABLED=true',
  'B00106_OWNER_OTP_HTTP_BINDING_ENABLED=true',
  'OWNER_APPROVAL_RECORDED=true','GRANTS_CLAIM=true',
  'DISPATCH_ENABLED=true','ACK_ENABLED=true'
 ])assert.equal(sources.includes(forbidden),false,forbidden);
});
