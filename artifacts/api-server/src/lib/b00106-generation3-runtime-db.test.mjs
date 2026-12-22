import test from 'node:test';
import assert from 'node:assert/strict';
import {connectGeneration3RuntimeWriter,requireGeneration3RuntimeWriter} from './b00106-generation3-runtime-db.mjs';
test('G3 writer default OFF before any driver import or caller-selected DSN',async()=>{
 await assert.rejects(connectGeneration3RuntimeWriter(),/DEFAULT_OFF/);
 await assert.rejects(connectGeneration3RuntimeWriter({client:{}}),/DEFAULT_OFF/);
 assert.throws(()=>requireGeneration3RuntimeWriter({query:async()=>null}),/AUTHENTICATED_WRITER_REQUIRED/);
});
