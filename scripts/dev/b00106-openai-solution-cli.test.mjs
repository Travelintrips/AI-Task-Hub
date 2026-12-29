// Isolated CLI contract tests. Never invoke runB006Cli, a fixed runtime directory,
// the canonical environment file, a network adapter, or a native worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,chmod,lstat,readFile,writeFile,rm,symlink,link} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  parseB006Stage,requireExecution,selectEnvironment,preserve,assertSource,
  B006_RUNTIME_DIRECTORY,B006_CANONICAL_ENV,B006_OWNED_RUNTIME_FILES,
} from './b00106-openai-solution-cli.mjs';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {B006_SOURCE_FILES} from './b00106-openai-solution-orchestration.mjs';

const checkout=fileURLToPath(new URL('../../',import.meta.url));
const commit='6'.repeat(40);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const config={sourceCommit:commit};
const stages=['show-plan','inspect','register','dispatch','initial','observe-initial','solve','observe-solve','execute','observe-execute','receiver-verify'];
const syntheticProducer='synthetic-only-producer-not-a-live-credential';
const nodePath='C:\\Users\\fixture\\OpenClaw\\node.exe';
const canonicalEnvironment=[
  '# Isolated literals, never loaded from the real environment.',
  'NODE_ENV=development',
  "export APP_ENV='development'",
  'AI_TASK_BRIDGE_TOKEN="'+syntheticProducer+'"',
  'AI_TASK_DEV_B00106_ENABLED=true',
  'AI_TASK_DEV_B00106_PROJECT_REF=xssrfshdrtdfupgqwfdw',
  'AI_TASK_DEV_B00106_RELEASE_ID=b00106-cli-isolated-test',
  'AI_TASK_DEV_B00106_SOURCE_COMMIT='+commit,
  'AI_TASK_DEV_B00106_OPENAI_MODEL=gpt-6-astra',
  'AI_TASK_DEV_B00106_NODE_BIN="'+nodePath+'"',
  'AI_TASK_DEV_B00106_EXECUTE=true',
  'AI_TASK_BRIDGE_ACK_TOKEN=synthetic-unselected-receiver',
  'SUPABASE_DATABASE_URL=synthetic-unselected-database',
  'OPENAI_API_KEY=synthetic-unselected-provider',
  'OPENCLAW_STATE_DIR=/synthetic/unselected-state',
  'AI_TASK_DEV_B00106_BASE_URL=https://invalid.example',
].join('\r\n');

function sourceFixture() {
  const headBytes=new Map(B006_OWNED_RUNTIME_FILES.map(path=>[path,Buffer.from('// Isolated source fixture: '+path+'\n')]));
  const files=new Map([...headBytes].map(([path,bytes])=>[path,Buffer.from(bytes)]));
  const tracked=new Set(B006_OWNED_RUNTIME_FILES),calls=[];
  const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:commit,
    files:B006_SOURCE_FILES.map(path=>({path,sha256:sha(headBytes.get(path))}))};
  const state={head:commit,status:'',headBytes,files,tracked,calls,manifest};
  const git=(program,args,options)=>{
    assert.equal(program,'git');
    assert.equal(options.cwd,checkout);
    calls.push([...args]);
    if(args[0]==='rev-parse')return state.head+'\n';
    if(args[0]==='status')return state.status;
    if(args[0]==='ls-files') {
      const requested=args.slice(args.indexOf('--')+1);
      if(requested.some(path=>!tracked.has(path)))throw Error('synthetic untracked file');
      return requested.join('\n')+'\n';
    }
    if(args[0]==='show') {
      const path=args[1].slice('HEAD:'.length);
      if(!headBytes.has(path))throw Error('synthetic missing Git blob');
      return headBytes.get(path);
    }
    throw Error('Unexpected source-check command');
  };
  const read=async path=>{
    const name=relative(checkout,path).split(sep).join('/');
    assert.ok(!name.startsWith('../')&&!name.startsWith('/'),'source read escaped fixed checkout');
    if(!files.has(name))throw Object.assign(Error('synthetic missing file'),{code:'ENOENT'});
    return files.get(name);
  };
  return {...state,git,read,state};
}

const ownershipAvailable=typeof process.getuid==='function'&&typeof process.getgid==='function';
async function privateFixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'b00106-cli-isolated-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  await chmod(directory,0o700);
  const owner={uid:process.getuid(),gid:process.getgid()};
  return {directory,owner,store:await openPrivateStore(directory,{owner})};
}

test('CLI accepts only one exact named stage and rejects path, URL, environment and action overrides',()=>{
  for(const stage of stages)assert.equal(parseB006Stage([stage]),stage);
  for(const args of [[],['INITIAL'],['ack'],['renew'],['reset'],['register','dispatch'],
    ['--env-file','/tmp/synthetic.env'],['initial','--directory=/tmp/other'],
    ['initial','--base-url=https://invalid.example'],['register','--execute']]) {
    assert.throws(()=>parseB006Stage(args),/B00106_CLI_STAGE_REQUIRED/);
  }
  assert.equal(B006_RUNTIME_DIRECTORY,'/etc/ai-task/b00106-openai-solution');
  assert.equal(B006_CANONICAL_ENV,'/etc/ai-task/development.env');
});

test('every effect-capable stage is default-off and only the literal launch flag enables it',()=>{
  for(const stage of stages) {
    const readonly=['show-plan','inspect'].includes(stage);
    for(const value of [undefined,null,false,true,'false','TRUE','1',1]) {
      const action=()=>requireExecution(stage,{AI_TASK_DEV_B00106_EXECUTE:value});
      if(readonly)assert.doesNotThrow(action);
      else assert.throws(action,/B00106_EXECUTION_DISABLED/);
    }
    assert.doesNotThrow(()=>requireExecution(stage,{AI_TASK_DEV_B00106_EXECUTE:'true'}));
  }
});

test('environment selection uses protected-file literals and ignores launch credential, URL and path overrides',()=>{
  const selected=selectEnvironment(canonicalEnvironment,{
    AI_TASK_DEV_B00106_EXECUTE:'false',
    NODE_ENV:'production',APP_ENV:'production',AI_TASK_BRIDGE_TOKEN:'synthetic-local-override',
    AI_TASK_DEV_B00106_NODE_BIN:'C:\\unreviewed\\node.exe',
    AI_TASK_DEV_B00106_SOURCE_COMMIT:'f'.repeat(40),
    AI_TASK_DEV_B00106_BASE_URL:'https://invalid.example',
    AI_TASK_DEV_B00106_ENV_FILE:'/tmp/unreviewed.env',
    AI_TASK_DEV_B00106_RUNTIME_DIRECTORY:'/tmp/unreviewed-runtime',
  });
  assert.deepEqual(selected,{
    NODE_ENV:'development',APP_ENV:'development',AI_TASK_BRIDGE_TOKEN:syntheticProducer,
    AI_TASK_DEV_B00106_ENABLED:'true',AI_TASK_DEV_B00106_PROJECT_REF:'xssrfshdrtdfupgqwfdw',
    AI_TASK_DEV_B00106_RELEASE_ID:'b00106-cli-isolated-test',AI_TASK_DEV_B00106_SOURCE_COMMIT:commit,
    AI_TASK_DEV_B00106_OPENAI_MODEL:'gpt-6-astra',AI_TASK_DEV_B00106_NODE_BIN:nodePath,
    AI_TASK_DEV_B00106_EXECUTE:'false',
  });
  assert.equal(selectEnvironment(canonicalEnvironment,{}).AI_TASK_DEV_B00106_EXECUTE,undefined);
  assert.equal(selectEnvironment('',{NODE_ENV:'development',AI_TASK_BRIDGE_TOKEN:syntheticProducer}).AI_TASK_BRIDGE_TOKEN,undefined);
});

test('duplicate selected keys are rejected, including identical values and export aliases',()=>{
  for(const text of [
    'NODE_ENV=development\nNODE_ENV=development',
    'APP_ENV=development\nexport APP_ENV=production',
    'AI_TASK_BRIDGE_TOKEN=\nAI_TASK_BRIDGE_TOKEN='+syntheticProducer,
  ])assert.throws(()=>selectEnvironment(text,{}),/B00106_ENV_DUPLICATE_KEY/);
  assert.deepEqual(selectEnvironment('UNRELATED=one\nUNRELATED=two',{}),{AI_TASK_DEV_B00106_EXECUTE:undefined});
});

test('unmatched endpoint quotes and interpolation are rejected without exposing input values',()=>{
  const marker='synthetic-private-marker';
  for(const value of ['"'+marker,"'"+marker,marker+'"',marker+"'",'"'+marker+"'",'"']) {
    assert.throws(()=>selectEnvironment('AI_TASK_BRIDGE_TOKEN='+value,{}),error=>
      error.message==='B00106_ENV_UNMATCHED_QUOTE'&&!error.message.includes(marker));
  }
  const invalid=[
    ['dollar-brace interpolation',String.fromCharCode(36)+'{'+marker+'}'],
    ['command substitution','$('+marker+')'],
    ['backtick substitution',String.fromCharCode(96)+marker+String.fromCharCode(96)],
    ['embedded NUL',marker+'\0'],
    ['embedded CR',marker+'\r'+marker],
  ];
  for(const [label,value] of invalid) {
    assert.throws(()=>selectEnvironment('AI_TASK_BRIDGE_TOKEN='+value,{}),error=>
      error.message==='B00106_ENV_INTERPOLATION_DENIED'&&!error.message.includes(marker),label);
  }
});

test('source checks accept only matching tracked HEAD bytes and an exact manifest',async()=>{
  const f=sourceFixture();
  await assertSource(config,f.manifest,{git:f.git,read:f.read});
  const shown=f.calls.filter(args=>args[0]==='show').map(args=>args[1].slice('HEAD:'.length)).sort();
  assert.deepEqual(shown,[...B006_OWNED_RUNTIME_FILES].sort());
  for(const required of ['scripts/dev/b00106-openai-solution-cli.mjs','scripts/dev/b00106-openai-solution-orchestration.mjs',
    'scripts/dev/b00105-initial-cli.mjs','scripts/dev/b00105-initial-orchestration.mjs',
    'artifacts/api-server/src/lib/b00104-worker-evidence.mjs'])assert.ok(shown.includes(required));
});

test('wrong HEAD and tracked changes fail before source content is accepted',async()=>{
  for(const patch of [{head:'f'.repeat(40)},{status:' M scripts/dev/b00106-openai-solution-cli.mjs\n'}]) {
    const f=sourceFixture();Object.assign(f.state,patch);
    await assert.rejects(assertSource(config,f.manifest,{git:f.git,read:f.read}),/B00106_EXACT_CLEAN_SOURCE_REQUIRED/);
    assert.equal(f.calls.some(args=>args[0]==='show'),false);
  }
});

test('an untracked replacement cannot pass a clean status or matching manifest',async()=>{
  for(const path of ['scripts/dev/b00106-openai-solution-worker.mjs','scripts/dev/b00105-initial-cli.mjs']) {
    const f=sourceFixture();f.tracked.delete(path);
    await assert.rejects(assertSource(config,f.manifest,{git:f.git,read:f.read}),/B00106_EXACT_(CLEAN|TRACKED)_SOURCE_REQUIRED/);
    assert.equal(f.calls.some(args=>args[0]==='show'),false);
  }
  const f=sourceFixture();
  const incomplete=(program,args,options)=>args[0]==='ls-files'
    ? B006_OWNED_RUNTIME_FILES.slice(1).join('\n')+'\n' : f.git(program,args,options);
  await assert.rejects(assertSource(config,f.manifest,{git:incomplete,read:f.read}),/B00106_EXACT_TRACKED_SOURCE_REQUIRED/);
});

test('filesystem bytes must match HEAD even when Git status is clean and a manifest is recomputed',async()=>{
  for(const path of ['scripts/dev/b00106-openai-solution-worker.mjs','artifacts/api-server/src/routes/job-bridge.ts','scripts/dev/b00105-initial-cli.mjs']) {
    const f=sourceFixture(),changed=Buffer.from('// Isolated modified source\n');
    f.files.set(path,changed);
    const item=f.manifest.files.find(file=>file.path===path);if(item)item.sha256=sha(changed);
    await assert.rejects(assertSource(config,f.manifest,{git:f.git,read:f.read}),/B00106_HEAD_BYTES_MISMATCH/);
  }
});

test('manifest hash mismatch and unavailable source checks fail closed with safe errors',async()=>{
  const f=sourceFixture();f.manifest.files[0].sha256='f'.repeat(64);
  await assert.rejects(assertSource(config,f.manifest,{git:f.git,read:f.read}),/B00106_EXACT_CLEAN_SOURCE_REQUIRED/);
  const other=sourceFixture();
  await assert.rejects(assertSource(config,other.manifest,{git:()=>{throw Error('synthetic-private-command-output');},read:other.read}),
    error=>error.message==='B00106_EXACT_CLEAN_SOURCE_REQUIRED');
  await assert.rejects(assertSource(config,other.manifest,{git:other.git,read:async()=>{throw Error('synthetic-private-file-output');}}),
    error=>error.message==='B00106_EXACT_CLEAN_SOURCE_REQUIRED');
});

test('immutable handoff replay preserves identical bytes and rejects every conflicting existing value',async()=>{
  const value={kind:'B00106_TEST_HANDOFF',phase:'initial',scope:{jobKey:'B001-06'}};
  let writes=0;
  await preserve({readEntry:async()=>({found:false}),write:async(name,saved)=>{writes++;assert.equal(name,'handoff-initial.json');assert.deepEqual(saved,value);}},'handoff-initial.json',value);
  assert.equal(writes,1);
  await preserve({readEntry:async()=>({found:true,value:{scope:{jobKey:'B001-06'},phase:'initial',kind:'B00106_TEST_HANDOFF'}}),write:async()=>{throw Error('replay must not write');}},'handoff-initial.json',value);
  for(const prior of [undefined,null,false,0,'',[],{...value,phase:'execute'}]) {
    await assert.rejects(preserve({readEntry:async()=>({found:true,value:prior}),write:async()=>{throw Error('conflict must not write');}},'handoff-initial.json',value),
      /B00106_HANDOFF_IMMUTABLE_CONFLICT/);
  }
});

test('handoff read and write failures propagate without a replacement write',async()=>{
  let writes=0;
  await assert.rejects(preserve({readEntry:async()=>{throw Error('synthetic read failure');},write:async()=>{writes++;}},'handoff-initial.json',{}),/synthetic read failure/);
  assert.equal(writes,0);
  await assert.rejects(preserve({readEntry:async()=>({found:false}),write:async()=>{throw Error('synthetic write failure');}},'handoff-initial.json',{}),/synthetic write failure/);
});

test('CLI handoffs use a protected temporary store and replay leaves the file unchanged',{skip:!ownershipAvailable},async t=>{
  const f=await privateFixture(t),value={kind:'B00106_TEST_HANDOFF',phase:'initial'};
  await f.store.withLock(()=>preserve(f.store,'handoff-initial.json',value));
  const path=join(f.directory,'handoff-initial.json'),before=await lstat(path),bytes=await readFile(path);
  assert.equal(before.mode&0o777,0o600);
  await f.store.withLock(()=>preserve(f.store,'handoff-initial.json',{phase:'initial',kind:'B00106_TEST_HANDOFF'}));
  assert.deepEqual(await readFile(path),bytes);assert.equal((await lstat(path)).mtimeMs,before.mtimeMs);
  await assert.rejects(f.store.withLock(()=>preserve(f.store,'handoff-initial.json',{...value,phase:'execute'})),/IMMUTABLE_CONFLICT/);
  assert.deepEqual(await readFile(path),bytes);
  for(const name of ['../outside.json','/tmp/outside.json','nested/file.json'])await assert.rejects(f.store.readEntry(name),/PRIVATE_FILENAME_INVALID/);
});

test('protected store distinguishes missing, null and corrupt records',{skip:!ownershipAvailable},async t=>{
  const f=await privateFixture(t);
  assert.deepEqual(await f.store.readEntry('missing.json'),{found:false});
  await f.store.write('null.json',null);
  assert.deepEqual(await f.store.readEntry('null.json'),{found:true,value:null});
  await writeFile(join(f.directory,'corrupt.json'),'{synthetic-invalid-json',{mode:0o600});
  await assert.rejects(f.store.readEntry('corrupt.json'),error=>error.message==='B00105_INPUT_JSON_INVALID');
});

test('unsafe permissions, symlinks, hardlinks and oversized files are refused',{skip:!ownershipAvailable},async t=>{
  const f=await privateFixture(t),plain=join(f.directory,'plain.json');
  await writeFile(plain,'{}',{mode:0o600});
  assert.equal(await readProtectedFile(plain,32,f.owner),'{}');
  await chmod(plain,0o644);
  await assert.rejects(readProtectedFile(plain,32,f.owner),/PROTECTED_FILE_REQUIRED/);
  await chmod(plain,0o600);
  await symlink(plain,join(f.directory,'symbolic.json'));
  await assert.rejects(f.store.readEntry('symbolic.json'),/PROTECTED_FILE_REQUIRED/);
  await link(plain,join(f.directory,'hardlink.json'));
  await assert.rejects(f.store.readEntry('hardlink.json'),/PROTECTED_FILE_REQUIRED/);
  const large=join(f.directory,'large.json');await writeFile(large,'0123456789',{mode:0o600});
  await assert.rejects(readProtectedFile(large,4,f.owner),/PROTECTED_FILE_REQUIRED/);
  await chmod(f.directory,0o755);
  await assert.rejects(openPrivateStore(f.directory,{owner:f.owner}),/PROTECTED_DIRECTORY_REQUIRED/);
});

test('coordinator lock admits one caller and preserves an unresolved existing lock',{skip:!ownershipAvailable},async t=>{
  const f=await privateFixture(t);let release,entered;
  const gate=new Promise(resolve=>{release=resolve;});
  const start=new Promise(resolve=>{entered=resolve;});
  let firstCalls=0,secondCalls=0;
  const first=f.store.withLock(async()=>{firstCalls++;entered();await gate;});
  await start;
  try {
    await assert.rejects(f.store.withLock(async()=>{secondCalls++;}),/COORDINATOR_LOCK_RECONCILE/);
  } finally {release();await first;}
  assert.equal(firstCalls,1);assert.equal(secondCalls,0);
  const path=join(f.directory,'coordinator.lock'),bytes=Buffer.from('synthetic unresolved intent\n');
  await writeFile(path,bytes,{mode:0o600});
  await assert.rejects(f.store.withLock(async()=>{secondCalls++;}),/COORDINATOR_LOCK_RECONCILE/);
  assert.equal(secondCalls,0);assert.deepEqual(await readFile(path),bytes);
});
