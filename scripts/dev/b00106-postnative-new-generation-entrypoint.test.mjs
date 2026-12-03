import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const text=readFileSync(new URL('./b00106-postnative-exit-wrapper.ps1',import.meta.url),'utf8');
test('new exit-65 wrapper uses pinned QA executable and explicit PowerShell child status',()=>{
 assert.match(text,/b00106-postnative-qa-child\.mjs/);
 assert.match(text,/node-v24\.22\.1-win-x64/);
 assert.match(text,/\$env:AI_TASK_DEV_B00106_POSTNATIVE_QA_EXECUTE='true'/);
 assert.match(text,/\$actualChildExit\s*=\s*\$LASTEXITCODE/);
 assert.match(text,/exit \$actualChildExit/);
 assert.doesNotMatch(text,/AI_TASK_BRIDGE_TOKEN|SUPABASE_DATABASE_URL|CALLBACK_ACK/);
 assert.doesNotMatch(text,/b00106-openai-solution-worker\.mjs/);
});
test('native driver has one-shot intent and no result, ACK or producer network path',()=>{
 const code=readFileSync(new URL('./b00106-postnative-worker.mjs',import.meta.url),'utf8');
 assert.match(code,/captureNativeOnce/);
 assert.match(code,/makePostnativeNativeIntent/);
 assert.match(code,/--session-key/);
 assert.match(code,/needsIndependentObservation:true/);
 assert.doesNotMatch(code,/fetch\(|'https:\/\/|https:\/\/api\.supabase\.com/);
 assert.doesNotMatch(code,/CALLBACK_ACK|INSERT INTO|UPDATE ai_task_bridge/);
});
