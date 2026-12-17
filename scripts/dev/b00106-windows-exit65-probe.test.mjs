import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('./b00106-windows-exit65-probe.ps1',import.meta.url));
const source=readFileSync(script,'utf8');
test('PowerShell proof invokes only a synthetic child, no original B001-06 worker',()=>{
 assert.match(source,/ValidateSet\('Synthetic65'\)/);
 assert.match(source,/Select-Object -First 1 -ExpandProperty Source/);
 assert.match(source,/Test-Path -LiteralPath \$node -PathType Leaf/);
 assert.match(source,/& \$node -e 'process\.exit\(65\)'/);
 assert.doesNotMatch(source.split('\n').filter(line=>!line.trimStart().startsWith('#')).join('\n'),/openclaw|b00106-qa-operation|AI_TASK_BRIDGE_TOKEN|database|curl|Invoke-RestMethod/i);
});
test('child exit is captured immediately, then explicitly forwarded',()=>{
 const child=source.indexOf("& $node -e 'process.exit(65)'");
 const capture=source.indexOf('$childExit = $LASTEXITCODE');
 const forward=source.lastIndexOf('exit $childExit');
 assert.ok(child>=0&&capture>child&&forward>capture);
 assert.doesNotMatch(source.slice(child,capture),/\bWrite-Output\b|\bGet-Date\b|\bnode\.exe\b/i);
});
test('Windows PowerShell CLI forwards the synthetic 65 instead of default 0',
 {skip:process.platform!=='win32'},()=>{
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',script,
  '-Mode','Synthetic65'],{encoding:'utf8',timeout:16000,windowsHide:true});
 assert.equal(result.status,65,JSON.stringify({error:result.error?.code,stderr:result.stderr?.slice(0,350)}));
 const parsed=JSON.parse(result.stdout.trim());
 assert.equal(parsed.kind,'B00106_WINDOWS_CHILD_EXIT_PROPAGATION_PROBE');
 assert.equal(parsed.childExitCode,65);
 assert.equal(parsed.createsWorker,false);
 assert.equal(parsed.grantsClaim,false);
 assert.equal(parsed.grantsAck,false);
});
