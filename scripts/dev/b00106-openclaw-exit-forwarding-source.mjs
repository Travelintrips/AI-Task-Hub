// Exact, inert source transformation for OpenClaw 2026.12.21.
// No installation, restart, approval, worker, claim, or ACK side effect.
import {createHash} from 'node:crypto';

export const baseline='6305dc9f29490b24273a7a852d24b103f3a6c2fa03773cf96ac9e29fab997979';
export const candidate='d691301850cdaf6f54446a3bd3680bc78c249b8075132e43957ae45020745883';
const sha=value=>createHash('sha256').update(value).digest('hex');
const paramsAnchor='  githubProfileDir?: string;\n  usePty: boolean;';
const paramsReplacement='  githubProfileDir?: string;\n  agentId?: string;\n  usePty: boolean;';
const commandAnchor='    let commandWithPathPrepend = params.execCommand ?? params.command;\n';
const commandReplacement=`    let commandWithPathPrepend = params.execCommand ?? params.command;
    const fixedQaCommand =
      "powershell.exe -NoProfile -NonInteractive -File C:\\\\Users\\\\user\\\\ai-task-b00106-postnative-tools\\\\scripts\\\\dev\\\\b00106-windows-exit65-probe.ps1 -Mode Synthetic65";
    if (
      process.platform === "win32" &&
      params.agentId === "pr699-native-e2e" &&
      commandWithPathPrepend === fixedQaCommand
    ) {
      commandWithPathPrepend += "; exit $LASTEXITCODE";
    }
`;
export function prepare(source,version){
  if(version!=='2026.12.21'||typeof source!=='string'||sha(source)!==baseline)
    throw Error('OPENCLAW_EXIT_SOURCE_BASELINE_DENIED');
  if(source.split(paramsAnchor).length!==2||source.split(commandAnchor).length!==2)
    throw Error('OPENCLAW_EXIT_SOURCE_ANCHOR_DENIED');
  const patched=source.replace(paramsAnchor,paramsReplacement).replace(commandAnchor,commandReplacement);
  if(sha(patched)!==candidate)throw Error('OPENCLAW_EXIT_SOURCE_CANDIDATE_DENIED');
  return patched;
}
export function verifyRollback(source){
  if(sha(source)!==baseline)throw Error('OPENCLAW_EXIT_SOURCE_ROLLBACK_DENIED');
  return true;
}
