// CST-DEV / B001-06 - authentic Windows collector process-token prerequisite.
// This is NOT a signing utility, cannot create or import a private key,
// cannot invoke OpenClaw and cannot authorize claim/result/ACK/Owner PASS.
// The collector account is staged DISABLED until separate approval.
// The native Windows process SID must equal the SID of the exact local account.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const deny=x=>{throw Error('B00106_WINDOWS_COLLECTOR_TOKEN_'+x)};
const NAME='CST_B00106_COLLECTOR';
// Pin the originally provisioned collector identity; recreating the same account name
// with a different SID must never inherit the old collector's trust.
const EXPECTED_COLLECTOR_SID='S-1-5-21-3660050100-1077864255-3161680279-1010';
const SID=/^S-1-5-21-(?:[0-9]{1,12}-){3}[0-9]{1,12}$/;
const FORBIDDEN_GROUP_SIDS=Object.freeze([
 'S-1-5-32-544', // Administrators
 'S-1-5-32-547', // Power Users
 'S-1-5-32-548', // Account Operators
 'S-1-5-32-549', // Server Operators
 'S-1-5-32-550', // Print Operators
 'S-1-5-32-551', // Backup Operators
 'S-1-5-32-552', // Replicator
 'S-1-5-32-555', // Remote Desktop Users
 'S-1-5-32-556', // Network Configuration Operators
 'S-1-5-32-578', // Hyper-V Administrators
 'S-1-5-32-580'  // Remote Management Users
]);
const WHOAMI='C:\\Windows\\System32\\whoami.exe';
const POWERSHELL='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const LOCAL_ACCOUNT_SCRIPT=[
 "$ErrorActionPreference='Stop';",
 "$a=Get-LocalUser -Name 'CST_B00106_COLLECTOR' -ErrorAction Stop;",
 "[PSCustomObject]@{Name=[string]$a.Name;SID=[string]$a.SID.Value;",
 "Enabled=[bool]$a.Enabled;PrincipalSource=[string]$a.PrincipalSource}",
 "|ConvertTo-Json -Compress"
].join('');

const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).sort().join('|')===[...keys].sort().join('|');
function validatedString(s,max=32768){
 if(typeof s!=='string'||s.length<5||s.length>max)deny('OS_OUTPUT_INVALID');
 return s.trim();
}
/** Parse the fixed whoami CSV (not shell text scraped by the worker). */
function csvUser(raw){
 const row=validatedString(raw,1024);
 const m=/^"([^"\r\n]{1,128})","(S-1-5-21-(?:[0-9]{1,12}-){3}[0-9]{1,12})"$/i.exec(row);
 if(!m)deny('WHOAMI_USER_CSV_INVALID');
 return {name:m[1],sid:m[2]};
}
function localAccount(raw){
 let value;try{value=JSON.parse(validatedString(raw,4096))}
 catch{deny('LOCAL_ACCOUNT_RESPONSE_INVALID')}
 if(!exact(value,['Name','SID','Enabled','PrincipalSource'])||
    value.Name!==NAME||!SID.test(value.SID)||
    typeof value.Enabled!=='boolean'||value.PrincipalSource!=='Local')
  deny('EXPECTED_LOCAL_ACCOUNT_NOT_VERIFIED');
 return value;
}
function checkInputs({whoamiUser,localUser,whoamiGroups}){
 const token=csvUser(whoamiUser),account=localAccount(localUser);
 if(!account.Enabled)deny('COLLECTOR_ACCOUNT_DISABLED');
 if(account.SID!==EXPECTED_COLLECTOR_SID)deny('COLLECTOR_SID_PIN_MISMATCH');
 // Match an exact local account name and OS SID; do not pin a hostname,
 // which may change when the DELL is renamed or domain-joined.
 const parts=token.name.split('\\');
 if(parts.length!==2||!parts[0]||
    parts[1].toLowerCase()!==NAME.toLowerCase()||
    token.sid!==account.SID)
  deny('WINDOWS_TOKEN_NOT_INDEPENDENT_COLLECTOR');
 // A Deny-only or elevated token exposing any administrative group is not
 // acceptable for independent evidence generation. A S4U normal user token
 // must have no membership in the four privileged local groups.
 const groups=validatedString(whoamiGroups,32768);
 if(!/S-1-5-32-545\b/.test(groups))
  deny('COLLECTOR_STANDARD_USERS_GROUP_REQUIRED');
 for(const group of FORBIDDEN_GROUP_SIDS){
  if(groups.includes(group))deny('PRIVILEGED_OR_REMOTE_LOGON_GROUP_DENIED');
 }
 return Object.freeze({
  kind:'B00106_INDEPENDENT_WINDOWS_COLLECTOR_TOKEN_VERIFIED',
  environment:'CST-DEV',
  accountName:NAME,collectorSid:account.SID,
  osTokenSidVerified:true,osLocalAccountEnabled:true,
  standardUserGroupVerified:true,privilegedTokenDenied:true,
  keyProvisioned:false,privateKeyUsed:false,
  receiptSigned:false,collectorReadyToSign:false,
  claimAttempted:false,workerInvoked:false,
  grantsClaim:false,grantsResult:false,grantsAck:false,
  ownerAccepted:false,releaseDecision:'NO_GO'
 });
}
const call=(path,args,maxBuffer=32768)=>execFileSync(path,args,{
 encoding:'utf8',timeout:5000,maxBuffer,windowsHide:true,
 stdio:['ignore','pipe','pipe']
});
function actualOS(){
 try{
  return {
   whoamiUser:call(WHOAMI,['/user','/fo','csv','/nh'],2048),
   localUser:call(POWERSHELL,['-NoLogo','-NoProfile','-NonInteractive',
      '-Command',LOCAL_ACCOUNT_SCRIPT],8192),
   whoamiGroups:call(WHOAMI,['/groups','/fo','csv','/nh'],32768)
  };
 }catch{deny('WINDOWS_IDENTITY_OS_READ_FAILED')}
}
/**
 * Cannot accept caller-provided identity in a non-test process, and is
 * default-OFF even for the non-admin Desktop Commander session.
 * A successful token read is necessary but NEVER sufficient to sign:
 * only an separately approved, SID-bound private key and native provenance
 * collector can do that.
 */
export function inspectB00106WindowsCollectorToken({
 syntheticEvidence,syntheticPlatform,syntheticEnv
}={}){
 const test=process.env.NODE_ENV==='test'&&
  process.env.NODE_TEST_CONTEXT==='child-v8';
 if(!test&&(syntheticEvidence!==undefined||
    syntheticPlatform!==undefined||syntheticEnv!==undefined))
  deny('SYNTHETIC_OS_TOKEN_OVERRIDE_FORBIDDEN');
 const platform=test?(syntheticPlatform??process.platform):process.platform;
 const env=test?(syntheticEnv??process.env):process.env;
 if(platform!=='win32'||env.NODE_ENV!=='development'||
    env.APP_ENV!=='development'||
    env.AI_TASK_DEV_B00106_WINDOWS_COLLECTOR_ENABLED!=='true')
  deny('DEFAULT_OFF_OR_WRONG_PLATFORM');
 const facts=syntheticEvidence??actualOS();
 if(!exact(facts,['whoamiUser','localUser','whoamiGroups']))
  deny('OS_FACT_SET_INVALID');
 return checkInputs(facts);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv.length!==3||process.argv[2]!=='read-only')
   deny('EXPLICIT_READ_ONLY_MODE_REQUIRED');
  const result=inspectB00106WindowsCollectorToken();
  console.log(JSON.stringify(result));
 }catch(e){
  const reason=typeof e?.message==='string'&&
    /^B00106_WINDOWS_COLLECTOR_TOKEN_[A-Z0-9_]+$/.test(e.message)?
    e.message:'B00106_WINDOWS_COLLECTOR_TOKEN_OS_VERIFICATION_FAILED';
  console.error(JSON.stringify({
   kind:'B00106_WINDOWS_COLLECTOR_TOKEN_NO_GO',
   reason,privateKeyUsed:false,receiptSigned:false,
   grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'
  }));
  process.exitCode=2;
 }
}
