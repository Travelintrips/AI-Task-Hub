import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';

const source = fs.readFileSync(new URL('./b00106-reader-bridge.mjs', import.meta.url));
const moduleUrl = 'data:text/javascript;base64,' + source.toString('base64');
const keys = [
  'B00106_APPROVAL_READER_DB_HOST', 'B00106_APPROVAL_READER_DB_PORT',
  'B00106_APPROVAL_READER_DB_USER', 'B00106_APPROVAL_READER_DB_PASSWORD',
  'B00106_DB_CA_PEM', 'B00106_DB_CA_SHA256'
];
const unit = '/run/credentials/b00106-bridge-qa-test.service';
const valid = Object.fromEntries(keys.map(key => [key, 'synthetic-' + key]));
const missing = {...valid};
delete missing[keys.at(-1)];

for (const [name, data, directory, collision] of [
  ['valid', valid, unit],
  ['missing', missing, unit],
  ['extra', {...valid, OTHER: 'unexpected'}, unit],
  ['empty', {...valid, B00106_DB_CA_SHA256: ' '}, unit],
  ['nul', {...valid, B00106_DB_CA_SHA256: 'a\0b'}, unit],
  ['collision', valid, unit, true],
  ['malformed', null, unit],
  ['wrong-unit', valid, '/run/credentials/other.service']
]) {
  test('reader credential ' + name, async t => {
    const saved = process.env;
    process.env = {CREDENTIALS_DIRECTORY: directory};
    if (collision) process.env[keys.at(-1)] = 'existing';
    const before = {...process.env};
    const read = t.mock.method(fs, 'readFileSync', path => {
      assert.equal(path, unit + '/b00106-reader.json');
      return data ? JSON.stringify(data) : '{';
    });
    syncBuiltinESMExports();
    try {
      const loading = import(moduleUrl + '#' + name);
      if (name === 'valid') {
        await loading;
        assert.deepEqual(process.env, {...before, ...valid});
      } else {
        await assert.rejects(loading, {message:'READER_CONFIG_REJECTED'});
        assert.deepEqual(process.env, before);
      }
      assert.equal(read.mock.callCount(), directory === unit ? 1 : 0);
    } finally {
      read.mock.restore();
      syncBuiltinESMExports();
      process.env = saved;
    }
  });
}
