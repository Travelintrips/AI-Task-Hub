import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createIssue1968OwnerPostgresRuntimePorts as create} from './issue1968-owner-postgres-runtime-ports.mjs';

const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
const ca='-----BEGIN CERTIFICATE-----\nSYNTHETIC_LOCAL_TEST_CA_ONLY\n-----END CERTIFICATE-----';
function env(){
  return {
    NODE_ENV:'development',
    APP_ENV:'development',
    CST_DEV_ISSUE1968_OWNER_OTP_ENABLED:'true',
    CST_DEV_ISSUE1968_OWNER_DECISION_STAGE_ENABLED:'true',
    CST_DEV_ISSUE1968_DB_CA_PEM:ca,
    CST_DEV_ISSUE1968_DB_CA_SHA256:sha(ca),
    CST_DEV_ISSUE1968_OTP_ISSUER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
    CST_DEV_ISSUE1968_OTP_ISSUER_DB_PORT:'5432',
    CST_DEV_ISSUE1968_OTP_ISSUER_DB_USER:'issue1968_owner_otp_issuer',
    CST_DEV_ISSUE1968_OTP_ISSUER_DB_PASSWORD:'SYNTHETIC_ONLY_ISSUER_PASSWORD',
    CST_DEV_ISSUE1968_DECISION_WRITER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
    CST_DEV_ISSUE1968_DECISION_WRITER_DB_PORT:'5432',
    CST_DEV_ISSUE1968_DECISION_WRITER_DB_USER:'issue1968_owner_decision_writer',
    CST_DEV_ISSUE1968_DECISION_WRITER_DB_PASSWORD:'SYNTHETIC_ONLY_WRITER_PASSWORD',
    CST_DEV_ISSUE1968_DECISION_READER_DB_HOST:'db.xssrfshdrtdfupgqwfdw.supabase.co',
    CST_DEV_ISSUE1968_DECISION_READER_DB_PORT:'5432',
    CST_DEV_ISSUE1968_DECISION_READER_DB_USER:'issue1968_owner_decision_reader',
    CST_DEV_ISSUE1968_DECISION_READER_DB_PASSWORD:'SYNTHETIC_ONLY_READER_PASSWORD'
  };
}

test('PostgreSQL runtime ports remain unavailable by default',()=>{
  assert.deepEqual(create({env:{NODE_ENV:'development',APP_ENV:'development'}}),{});
});
test('PostgreSQL runtime ports remain unavailable in production',()=>{
  const e=env();e.NODE_ENV='production';e.APP_ENV='production';
  assert.deepEqual(create({env:e}),{});
});
test('missing dedicated TLS role settings fail before opening a connection',()=>{
  const e=env();delete e.CST_DEV_ISSUE1968_DECISION_READER_DB_PASSWORD;
  assert.throws(()=>create({env:e}),/ISSUE1968_POSTGRES_DEDICATED_TLS_ROLE_CONFIGURATION_REQUIRED/);
});
test('wrong database host or role identity fails closed',()=>{
  for(const [key,value] of [
    ['CST_DEV_ISSUE1968_OTP_ISSUER_DB_HOST','localhost'],
    ['CST_DEV_ISSUE1968_DECISION_WRITER_DB_USER','postgres'],
    ['CST_DEV_ISSUE1968_DECISION_READER_DB_PORT','6543']
  ]){
    const e=env();e[key]=value;
    assert.throws(()=>create({env:e}),/ISSUE1968_POSTGRES_DEDICATED_TLS_ROLE_CONFIGURATION_REQUIRED/);
  }
});
test('CA fingerprint mismatch fails closed before any database connection',()=>{
  const e=env();e.CST_DEV_ISSUE1968_DB_CA_SHA256='0'.repeat(64);
  assert.throws(()=>create({env:e}),/ISSUE1968_POSTGRES_DEDICATED_TLS_ROLE_CONFIGURATION_REQUIRED/);
});
test('complete isolated config exposes role-separated methods without connecting at construction',()=>{
  const ports=create({env:env()});
  assert.equal(typeof ports.preflight,'function');
  assert.equal(typeof ports.reserveIssueOnce,'function');
  assert.equal(typeof ports.reserveAttemptOnce,'function');
  assert.equal(typeof ports.insertDecisionOnce,'function');
  assert.equal(typeof ports.readDecisionOnce,'function');
});
