// CST-DEV / B001-06 - authentic Windows collector process-token prerequisite.
// Operational entrypoint always reads the current OS; no caller-supplied evidence.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {validateB00106WindowsCollectorEvidence} from './b00106-windows-collector-token-validation.mjs';
const deny=x=>{throw Error('B00106_WINDOWS_COLLECTOR_TOKEN_'+x)};
const WHOAMI='C:\\Windows\\System32\\whoami.exe';
const POWERSHELL='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const LOCAL_ACCOUNT_SCRIPT=["$ErrorActionPreference='Stop';","$a=Get-LocalUser -Name 'CST_B00106_COLLECTOR' -ErrorAction Stop;","[PSCustomObject]@{Name=[string]$a.Name;SID=[string]$a.SID.Value;","Enabled=[bool]$a.Enabled;PrincipalSource=[string]$a.PrincipalSource}","|ConvertTo-Json -Compress"].join('');
const call=(path,args,maxBuffer=32768)=>execFileSync(path,args,{encoding:'utf8',timeout:5000,maxBuffer,windowsHide:true,stdio:['ignore','pipe','pipe']});
function actualOS(){try{return {whoamiUser:call(WHOAMI,['/user','/fo','csv','/nh'],2048),localUser:call(POWERSHELL,['-NoLogo','-NoProfile','-NonInteractive','-Command',LOCAL_ACCOUNT_SCRIPT],8192),whoamiGroups:call(WHOAMI,['/groups','/fo','csv','/nh'],32768)};}catch{deny('WINDOWS_IDENTITY_OS_READ_FAILED');}}
export function inspectB00106WindowsCollectorToken(){if(process.platform!=='win32'||process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||process.env.AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED!=='true')deny('DEFAULT_OFF_OR_WRONG_PLATFORM');return validateB00106WindowsCollectorEvidence(actualOS());}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{if(process.argv.length!==3||process.argv[2]!=='read-only')deny('EXPLICIT_READ_ONLY_MODE_REQUIRED');console.log(JSON.stringify(inspectB00106WindowsCollectorToken()));}catch(e){const reason=typeof e?.message==='string'&&/^B00106_WINDOWS_COLLECTOR_TOKEN_[A-Z0-9_]+$/.test(e.message)?e.message:'B00106_WINDOWS_COLLECTOR_TOKEN_OS_VERIFICATION_FAILED';console.error(JSON.stringify({kind:'B00106_WINDOWS_COLLECTOR_TOKEN_NO_GO',reason,privateKeyUsed:false,receiptSigned:false,grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'}));process.exitCode=2;}}
