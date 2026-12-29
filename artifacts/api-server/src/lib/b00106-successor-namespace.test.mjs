import test from 'node:test';
import assert from 'node:assert/strict';
import {isReservedB00106SuccessorIdentifier as reserved,
 isReservedB00106SuccessorBridge as bridge,b00106SuccessorGenericWriteDeniedSql as sql}
 from './job-bridge-validation.ts';
const canonical='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06';
const prefix='b00106-successor:978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const other='batch:10000000-0000-4000-8000-000000000001:job:B001-06';
for(const value of [prefix,prefix+':10000000-0000-4000-8000-000000000002',
 prefix.toUpperCase(),'  '+prefix+'  ','b00106-successor',other,other.toLowerCase(),
 canonical.toLowerCase(),canonical.toUpperCase()]){
 test('reserved successor identifier denied: '+value,()=>assert.equal(reserved(value),true));
}
for(const value of [canonical,'batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-05',
 'batch:10000000-0000-4000-8000-000000000001:job:B001-07',
 'ordinary-job','b00106-successor-other',null,undefined]){
 test('existing unrelated/canonical identity unaffected: '+String(value),()=>assert.equal(reserved(value),false));
}
test('either identity field reserves the row regardless of source',()=>{
 assert.equal(bridge({external_id:'normal',idempotency_key:prefix}),true);
 assert.equal(bridge({external_id:prefix,idempotency_key:'normal'}),true);
 assert.equal(bridge({external_id:canonical,idempotency_key:canonical}),false);
 assert.equal(bridge(null),false);
});
test('atomic SQL checks both fixed columns and rejects arbitrary aliases',()=>{
 for(const alias of ['', 'b']){
  const predicate=sql(alias);
  assert.ok(predicate.includes((alias?'b.':'')+'external_id'));
  assert.ok(predicate.includes((alias?'b.':'')+'idempotency_key'));
  assert.ok(predicate.includes("'b00106-successor:%'"));
  assert.ok(predicate.includes("'"+canonical+"'"));
 }
 assert.throws(()=>sql('evil; drop table x'),/ALIAS_INVALID/);
});


const replacementPrefix='b00106-successor-replacement-v1:279452c5-0ba9-4ddc-8666-b4bd6aa58819';
const replacementId='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
test('replacement is protected by the same generic-write guard, not an unreserved bridge',()=>{
 for(const id of [replacementPrefix,replacementPrefix+':'+replacementId,replacementId,
  replacementPrefix.toUpperCase(),'  '+replacementPrefix+'  ','b00106-successor-replacement-v1']){
  assert.equal(reserved(id),true);
  assert.equal(bridge({idempotency_key:id,external_id:'normal'}),true);
  assert.equal(bridge({external_id:id,idempotency_key:'normal'}),true);
 }
 for(const a of ['', 'b']){
  const predicate=sql(a);
  assert.ok(predicate.includes("'b00106-successor-replacement-v1:%'"));
  assert.ok(predicate.includes("'"+replacementId+"'"));
 }
 assert.equal(reserved('b00106-successor-replacement-v1-other'),false);
});
