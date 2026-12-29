#!/usr/bin/env node
// Advisory only. Journal presence never establishes authority or Final ACK.
import {join} from 'node:path';
import {openPrivateStore} from './b00105-initial-cli.mjs';
import {SUCCESSOR_ACTIVATION_ROOT as root} from './b00106-successor-host-checkpoint.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';

async function snapshot() {
  if (process.getuid?.() !== 0 || process.argv.length !== 2) throw Error();
  const {bridgeJobId} = generation3Identity();
  const coordinator = await openPrivateStore(join(root,'coordinator',bridgeJobId));
  const receiver = await openPrivateStore(join(root,'receiver-journal',bridgeJobId));
  const names = ['initial-continuation-renewal-handoff.json','solution-handoff.json'];
  const records = await Promise.all(names.map(name => coordinator.readEntry(name)));
  const completion = await receiver.readEntry('completion.json');
  const value = completion.value;
  const hasReceipts = completion.found && value?.intent === true &&
    [value.ackReceiptId,value.acceptanceReceiptId,value.acceptanceProofHash]
      .every(v => typeof v === 'string' && v.trim().length > 0);
  const next = hasReceipts ? 'VERIFY_FINAL_READBACK' :
    completion.found ? 'RECONCILE_COMPLETION' :
    records[1].found ? 'VERIFY_SOLUTION_READBACK' :
    records[0].found ? 'RECONCILE_TRANSPORT' : 'VERIFY_INDEPENDENT_CHECKPOINT';
  return {environment:'CST-DEV',generation:3,mode:'ADVISORY_ONLY',
    renewalHandoffPresent:records[0].found,solutionHandoffPresent:records[1].found,
    completionPresent:completion.found,next,allowDispatch:false,allowRetry:false};
}

try {
  console.log(JSON.stringify(await snapshot()));
} catch {
  console.error('B00106_G3_RESUME_HOLD');
  process.exitCode = 2;
}
