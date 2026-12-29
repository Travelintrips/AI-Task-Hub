// Synthetic new-generation fixture. No live native/bridge/Owner access.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {POSTNATIVE_OBSERVED_FILES} from './b00106-postnative-initial-observer.mjs';
import {canonicalBytes,preparePostnativeGeneration} from './b00106-postnative-generation-contract.mjs';
import {sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {makePostnativeNativeIntent} from './b00106-postnative-qa-child.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {fixture,now,gen} from './b00106-postnative-generation-test-fixture.mjs';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {projectB006Native,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
const TEST_RUN='00000000-0000-4000-8000-000000000909';
const TEST_SESSION='00000000-0000-4000-8000-000000000910';
const digest=b=>createHash('sha256').update(b).digest('hex');
export async function fixtureEvidence({outcome='FAILED',nativeToolExitUnavailable=false}={}) {
 if(nativeToolExitUnavailable&&outcome!=='BLOCKED')throw Error('B00106_SYNTHETIC_UNKNOWN_ONLY_WHEN_BLOCKED');
 const f=fixture();
 const prep=preparePostnativeGeneration({claimBytes:canonicalBytes(f.claim),
  readbackBytes:canonicalBytes(f.readback),rootReleaseBytes:canonicalBytes(f.release),
  planBytes:canonicalBytes(f.plan),now});
 const instruction=prep.instruction,ins=prep.instructionBytes,
  seal=canonicalBytes(sealPostnativeHandoff(prep));
 const intent=canonicalBytes(makePostnativeNativeIntent({instructionBytes:ins,sealBytes:seal}));
 const dir=mkdtempSync(join(tmpdir(),'b00106-postnative-observer-'));
 try{
   const qa=await runB006Qa({root:dir,operationId:instruction.bridgeJobId,
    sourceCommit:instruction.sourceCommit,phase:'initial',
    now:()=>new Date(now+20000).toISOString()});
   assert.equal(qa.exitCode,65);
   const qaIntent=readFileSync(join(dir,'initial-intent.json')),
    original=readFileSync(join(dir,'original.json')),
    artifact=readFileSync(join(dir,'attempt1.json'));
   const report={kind:'B00106_POSTNATIVE_INITIAL_REPORT',
    phase:'initial',generationId:gen,bridgeJobId:instruction.bridgeJobId,
    sourceCommit:instruction.sourceCommit,
    outcome,exitCode:outcome==='FAILED'?65:(nativeToolExitUnavailable?null:0),
    failureCode:outcome==='FAILED'?'JSON_PARSE_ERROR':
      (nativeToolExitUnavailable?'NATIVE_TOOL_EXIT_UNAVAILABLE':'EXIT_CODE_OBSERVATION_MISMATCH'),
    commandHash:evidenceHash(instruction.qaCommand),
    artifactSha256:digest(artifact),originalNativeRunId:POSTNATIVE_RUN,
    sessionKey:instruction.sessionKey,
    rootReleaseSha256:instruction.release.rootReleaseSha256};
   const model=instruction.sourcePlan.config.model;
   const raw={status:'ok',runId:TEST_RUN,result:{
     payloads:[{text:JSON.stringify(report)}],
     meta:{agentMeta:{
       provider:'openai',model,
       terminalReceipt:{runId:TEST_RUN,turnId:TEST_RUN,sessionId:TEST_SESSION,
       terminalDisposition:'visible',rerouted:false,
       successfulToolNames:['functions.exec'],
       requested:{provider:'openai',model},
       effective:{provider:'openai',model,responseModel:model}}
     }}
   }};
   const rawBytes=Buffer.from(JSON.stringify(raw));
   const native=projectB006Native(raw,'initial',instruction.sourcePlan.config);
   const nativeReceiptBytes=canonicalBytes(native);
   const captureBytes=canonicalBytes({...JSON.parse(intent),
     kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,
     stdoutSha256:digest(rawBytes)});
   const input={instructionBytes:ins,sealBytes:seal,nativeIntentBytes:intent,
     rawBytes,captureBytes,nativeReceiptBytes,qaIntentBytes:qaIntent,
     originalBytes:original,artifactBytes:artifact,
     fileNames:[...POSTNATIVE_OBSERVED_FILES],
     oldFileHashes:{...POSTNATIVE_OLD_FILE_HASHES},
     measuredQa:{childExitCode:65,wrapperExitCode:65,cached:true,
       artifactSha256:digest(artifact),originalSha256:digest(original),
       filesUnchanged:true,measurementSource:'INDEPENDENT_DELL_PROCESS'}};
   return {input,report,now:now+25000};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
