import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeB00106OwnerSteps as view} from './b00106-owner-simple-flow.ts';
const base={jobStatus:'PENDING',checkpoint:null,availableActions:[]};
const noAuthority=p=>{
 assert.equal(p.approvalGranted,false);
 assert.equal(p.workerAuthorized,false);
 assert.equal(p.ackAuthorized,false);
 assert.equal(p.prodAuthorized,false);
};
test('waiting evidence does not ask Owner for a new OTP or approve anything',()=>{
 const result=view(base);
 assert.equal(result.state,'waiting_engineering');
 assert.equal(result.action,null);
 assert.match(result.nextInstruction,/OTP identitas tidak perlu diulang/);
 noAuthority(result);
});
test('one ready server-side action becomes exactly one Owner choice',()=>{
 for(const action of ['reclaim','retry','accept']){
  const r=view({...base,jobStatus:action==='accept'?'FAILED':'PENDING',
   availableActions:[action]});
  assert.equal(r.state,'ready_owner');
  assert.equal(r.action,action);
  noAuthority(r);
 }
});
test('simultaneous approval paths or malformed input fail closed',()=>{
 for(const actions of [
  ['reclaim','retry'],['link','accept'],['unsupported'],['reclaim','accept'],
 ]){
  const r=view({...base,availableActions:actions});
  assert.equal(r.state,'blocked');
  assert.equal(r.action,null);
  noAuthority(r);
 }
});
test('action cannot cross a job lifecycle state even when UI data is malformed',()=>{
 for(const [jobStatus,action] of [
  ['RUNNING','reclaim'],['FAILED','retry'],['PENDING','accept'],
  ['PASS','accept'],['BLOCKED','reclaim']
 ]){
  const r=view({...base,jobStatus,availableActions:[action]});
  assert.equal(r.action,null);
  assert.equal(r.state,'blocked');
  noAuthority(r);
 }
});
test('readiness errors suppress even otherwise ready Owner actions',()=>{
 const r=view({...base,readinessError:true,availableActions:['reclaim']});
 assert.equal(r.state,'blocked');
 assert.equal(r.action,null);
 noAuthority(r);
});
test('PASS requires independently verified server functional checkpoint',()=>{
 const unproved=view({...base,jobStatus:'PASS'});
 assert.equal(unproved.state,'blocked');
 assert.equal(unproved.action,null);
 const proved=view({...base,jobStatus:'PASS',
  checkpoint:'FUNCTIONAL_COMPLETE_B00106 evidence-verified',
  availableActions:['reclaim']});
 assert.equal(proved.state,'complete');
 assert.equal(proved.action,null);
 noAuthority(proved);
});
test('all actions are strictly presentation only',()=>{
 for(const s of [
  view(base),view({...base,availableActions:['retry']}),
  view({...base,jobStatus:'FAILED',availableActions:['accept']}),
 ]){
  assert.deepEqual([s.approvalGranted,s.workerAuthorized,s.ackAuthorized,s.prodAuthorized],
   [false,false,false,false]);
 }
});

test('Owner UI has three stages and one guarded primary action',async()=>{
 const {readFileSync}=await import('node:fs');
 const ownerUi=readFileSync(new URL('../components/b00106-owner-solution.tsx',import.meta.url),'utf8');
 assert.match(ownerUi,/aria-label="Tiga tahap B001-06"/);
 assert.match(ownerUi,/Langkah berikut: \{simple\.nextInstruction\}/);
 assert.match(ownerUi,/simple\.state !== 'ready_owner'/);
 assert.match(ownerUi,/onClick=\{runOneOwnerAction\}/);
 assert.match(ownerUi,/<details className="border-t pt-3 text-sm">/);
 assert.match(ownerUi,/review teknis/i);
 assert.match(ownerUi,/readB00106NoEffectReadiness/);
 assert.match(ownerUi,/readB00106Retry1Readiness/);
 assert.match(ownerUi,/B00106PostnativeOwner/);
 assert.doesNotMatch(ownerUi,/Solusi otomatis OpenAI B001-06<\/h2>/);
});
test('verified OTP page links to job but never authorizes claim or worker',async()=>{
 const {readFileSync}=await import('node:fs');
 const page=readFileSync(new URL('../pages/b00106-owner-otp.tsx',import.meta.url),'utf8');
 assert.match(page,/\{verified && <a href=\{\x60\/autonomous-batches\/\$\{B00106_BATCH_ID\}\x60\}/);
 assert.match(page,/claim, worker, dan ACK tetap tidak diizinkan/);
 assert.doesNotMatch(page,/approveB00106NoEffectReclaim\(/);
});

test('failed Owner action is visible before collapsed detail and blocks blind retry',async()=>{
 const {readFileSync}=await import('node:fs');
 const src=readFileSync(new URL('../components/b00106-owner-solution.tsx',import.meta.url),'utf8');
 const main=src.split('<details className="border-t pt-3 text-sm">')[0];
 assert.match(main,/ownerActionFailed && <p role="alert"/);
 assert.match(main,/Jangan klik ulang sebelum memeriksa status terbaru/);
 assert.match(main,/readinessError: \(reclaim\.isError \|\| retry1\.isError \|\| ownerActionFailed\)/);
 assert.match(main,/approveReclaim\.reset\(\)/);
 assert.match(main,/approveRetry1\.reset\(\)/);
 assert.match(main,/accept\.reset\(\)/);
 assert.match(main,/availableActions: ownerActionSucceeded \? \[\] : candidates/);
});

test('no hidden fallback approval can bypass the primary Owner action lock',async()=>{
 const {readFileSync}=await import('node:fs');
 const root=new URL('../components/b00106-owner-solution.tsx',import.meta.url);
 const parent=readFileSync(root,'utf8');
 const postnative=readFileSync(new URL('../components/b00106-postnative-owner.tsx',import.meta.url),'utf8');
 const detail=parent.split('<details className="border-t pt-3 text-sm">')[1]||'';
 assert.doesNotMatch(detail,/approveReclaim\.mutate\(/);
 assert.doesNotMatch(detail,/approveRetry1\.mutate\(/);
 assert.doesNotMatch(detail,/accept\.mutate\(/);
 assert.doesNotMatch(detail,/simple\.action !== '(?:reclaim|retry|accept)'/);
 assert.match(parent,/locked=\{ownerActionFailed \|\| ownerActionSucceeded/);
 assert.match(postnative,/const postnativeLocked=/);
 assert.match(postnative,/approval\.isError\|\|renewedApproval\.isError/);
 assert.match(postnative,/disabled=\{postnativeLocked\|\|q\.isFetching\}/);
 assert.match(parent,/ownerActionFailed \|\|\s*ownerActionSucceeded \|\| simple\.state === 'blocked'/);
});
