import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePinnedReaderDsn,readAuthenticatedB00106DbFacts,readAuthenticatedB00106PreclaimState} from './b00106-postnative-direct-reader.mjs';
const good='postgresql://ai_task_b00106_observer_dev:secret@db.xssrfshdrtdfupgqwfdw.supabase.co:5432/postgres?sslmode=verify-full&sslrootcert=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt';
test('pins direct CST-DEV role and strict server certificate',()=>{
 const x=parsePinnedReaderDsn(good);
 assert.equal(x.host,'db.xssrfshdrtdfupgqwfdw.supabase.co');
 assert.equal(x.port,5432);assert.equal(x.user,'ai_task_b00106_observer_dev');
});
for(const [name,dsn] of [
 ['wrong project',good.replace('xssrfshdrtdfupgqwfdw','nzdweipzckfszczzqtuw')],
 ['wrong user',good.replace('ai_task_b00106_observer_dev','postgres')],
 ['pooler',good.replace('db.xssrfshdrtdfupgqwfdw.supabase.co','aws-1-ap-southeast-2.pooler.supabase.com')],
 ['TLS off',good.replace('sslmode=verify-full','sslmode=disable')],
 ['TLS relaxed',good.replace('verify-full','require')],
 ['wrong port',good.replace(':5432/',':6543/')],
 ['wrong database',good.replace('/postgres?','/template1?')],
 ['untrusted CA path',good.replace('supabase-root-ca-2021.crt','untrusted-ca.crt')],
 ['missing pinned CA',good.replace('&sslrootcert=/etc/ai-task/dev-public-ca/supabase-root-ca-2021.crt','')],
 ['extra DSN options',good+'&application_name=other'],
 ['missing password',good.replace('observer_dev:secret@','observer_dev@')],
 ['invalid url','not-an-url']
])test('rejects '+name,()=>assert.throws(()=>parsePinnedReaderDsn(dsn),/DIRECT_READER_/));
test('rejects direct read without encrypted mounted systemd credential',async()=>{
 await assert.rejects(readAuthenticatedB00106DbFacts({credentialsDirectory:'/tmp/fake'}),
  /ROOT_SYSTEMD_CREDENTIAL_REQUIRED/);
});
