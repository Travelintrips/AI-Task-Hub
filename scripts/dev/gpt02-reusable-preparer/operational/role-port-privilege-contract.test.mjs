import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const source=readFileSync(new URL('./role-port.mjs',import.meta.url),'utf8');
test('role catalog rejects explicit role grants, not PostgreSQL PUBLIC defaults',()=>{
  assert.match(source,/aclexplode\(coalesce\(t\.relacl,pg_catalog\.acldefault\('r',t\.relowner\)\)\)/);
  assert.match(source,/acl\.grantee=r\.oid AND acl\.privilege_type IN \('SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'\)/);
  assert.match(source,/aclexplode\(a\.attacl\)/);
  assert.match(source,/a\.attnum>0 AND NOT a\.attisdropped AND acl\.grantee=r\.oid/);
  assert.doesNotMatch(source,/pg_catalog\.has_table_privilege\(r\.oid/);
  assert.doesNotMatch(source,/pg_catalog\.has_any_column_privilege\(r\.oid/);
});
