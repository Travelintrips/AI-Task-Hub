import test from 'node:test';
import assert from 'node:assert/strict';
import {createB00106OwnerIdentityMailPort as make} from './b00106-owner-identity-mail.mjs';
process.env.NODE_ENV='test';process.env.APP_ENV='development';
const env={NODE_ENV:'development',APP_ENV:'development',
 SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',
 SMTP_USER:'sender@example.invalid',SMTP_FROM:'sender@example.invalid',
 SMTP_PASS:'existing-dev-smtp-secret'};
const owner='owner@example.invalid';
const issued={to:owner,subject:'Verifikasi identitas B001-06 CST-DEV',
 text:'Kode verifikasi identitas B001-06: 12345678'};
const factory=()=>({sendMail:async m=>({accepted:[m.to],rejected:[]})});
test('identity email is a new restricted template, never approval',async()=>{
 const deliver=await make({env,verifiedOwnerEmail:owner,createTransport:factory});
 assert.deepEqual(await deliver(issued),{ok:true});
 for(const changed of [
  {subject:'Persetujuan B001-06 CST-DEV'},
  {text:'Kode B001-06: 12345678'},
  {to:'attacker@example.invalid'},
  {ownerApprovalRecorded:true}
 ]){
  assert.deepEqual(await deliver({...issued,...changed}),{ok:false});
 }
});
test('unknown sender, relaxed SMTP or spoofed email denied',async()=>{
 for(const update of [
  {SMTP_HOST:'evil.invalid'},
  {SMTP_PORT:'587'},
  {SMTP_FROM:'other@example.invalid'},
  {APP_ENV:'production'},
  {SMTP_PASS:''}
 ]){
  await assert.rejects(make({env:{...env,...update},
   verifiedOwnerEmail:owner,createTransport:factory}));
 }
 for(const email of ['Owner@example.invalid','attacker@example.invalid\n']){
  await assert.rejects(make({env,verifiedOwnerEmail:email,createTransport:factory}));
 }
});
test('SMTP reject or exception fails closed without outputting code',async()=>{
 const denied=await make({env,verifiedOwnerEmail:owner,
  createTransport:()=>({sendMail:async()=>({accepted:[],rejected:[owner]})})});
 assert.deepEqual(await denied(issued),{ok:false});
 const failing=await make({env,verifiedOwnerEmail:owner,
  createTransport:()=>({sendMail:async()=>{throw Error('transport unavailable')}})});
 assert.deepEqual(await failing(issued),{ok:false});
});
