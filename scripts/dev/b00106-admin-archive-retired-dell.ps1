# B001-06 historical archive only. Default read-only; no process termination,
# AppLocker/WDAC policy, credential, shared ACL, task, source, DB or PROD change.
# -ApplyArchive requires an explicitly elevated existing Windows administrator.
# The output is NOT an exclusion receipt and cannot authorize OTP or execution.
[CmdletBinding()]
param([switch]$ApplyArchive)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

$parent='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
$run='3974e24f-803f-44d5-8f92-94632e1ed161'
$sourceSha='3f4fd7d8bdfd9254e987b462eb93dc56da718299'
$source='C:\Users\user\AppData\Local\AI-Core\b00106-evidence\'+$parent
$archiveBase='C:\ProgramData\CST-B00106-Retired'
$archive=Join-Path $archiveBase $parent
$expected=@{
 'initial-instruction.json'='5ac89adf746c2df4f0d8030446ec9fd0f01d519e3a9bb00beca733d83fae1cdb'
 'initial-native-intent.json'='facdd1a87ade3b2f108225e618e3513c0d92b19e9d33cfe164f7c57185636831'
 'initial-native.stdout.json'='f1c81ce9afca8ed9c5fa85b97a1dd70e0e8a5a2dfba0a38160054b3611f3df2a'
 'initial-native.capture.json'='6402ec635ced57a001ae5c43e51ca4b64313fd0dd9062f1a7c49eb1195b85467'
 'initial-native.receipt.json'='38d355134914dede39df6757bc420483548f0976fb2a9a84274e0236e1ff7814'
 'original.json'='4e527f8436684744858c08bbac0eafcdfed20496108b87a0da0416f40edf72d1'
 'attempt1.json'='75f0e37892c9f893b291006f2e68aa54cd72a58867d278458fea39a9cef0de2d'
}
$names=@($expected.Keys)+@('initial-first-lease-0111dc29cf11e38063bed7478b7b774c672a5fe2522ae4547f6a926d247dfb2c.json','initial-intent.json','initial-reclaim-stage-intent.json')
$trusted=@('S-1-5-18','S-1-5-32-544')
$adminSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-32-544')
$systemSid=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
$me=[Security.Principal.WindowsIdentity]::GetCurrent()
$elevated=(New-Object Security.Principal.WindowsPrincipal($me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

function Assert-NoReparse([string]$Path) {
 $current=Get-Item -LiteralPath $Path -Force
 while($null -ne $current) {
  if(($current.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'REPARSE_PATH_DENIED'}
  if($current -is [IO.FileInfo]){$current=$current.Directory}else{$current=$current.Parent}
 }
}
function Hash-Bytes([byte[]]$Bytes){
 $h=[Security.Cryptography.SHA256]::Create()
 try{return ([BitConverter]::ToString($h.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
}
function Read-Bounded([string]$Path) {
 Assert-NoReparse $Path
 $before=Get-Item -LiteralPath $Path -Force
 if($before.PSIsContainer -or $before.Length -lt 1 -or $before.Length -gt 1048576){throw 'UNEXPECTED_FILE_SHAPE'}
 $f=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 try{
  if($f.Length -ne $before.Length){throw 'FILE_SIZE_CHANGED'}
  $bytes=New-Object byte[] ([int]$f.Length)
  $used=0
  while($used -lt $bytes.Length){$n=$f.Read($bytes,$used,$bytes.Length-$used);if($n -le 0){throw 'FILE_READ_INCOMPLETE'};$used+=$n}
  return ,$bytes
 }finally{$f.Dispose()}
}
function Assert-ExactNames([string]$Path,[string[]]$Wanted){
 $actual=@(Get-ChildItem -LiteralPath $Path -Force | ForEach-Object {$_.Name})
 if(@(Compare-Object -ReferenceObject ($Wanted|Sort-Object) -DifferenceObject ($actual|Sort-Object)).Count -ne 0){throw 'HISTORICAL_INVENTORY_CHANGED'}
}
function Check-ProcessScope {
 $all=@(Get-CimInstance Win32_Process)
 $ignore=@($PID);$cursor=$PID
 for($i=0;$i -lt 16;$i++){
  $p=$all|Where-Object {$_.ProcessId -eq $cursor}|Select-Object -First 1
  if(!$p -or !$p.ParentProcessId){break}
  $cursor=$p.ParentProcessId;$ignore+=$cursor
 }
 $hits=@($all|Where-Object {$_.ProcessId -notin $ignore -and $_.CommandLine -and ($_.CommandLine.Contains($parent) -or $_.CommandLine.Contains($run) -or $_.CommandLine.Contains($sourceSha))})
 $services=@(Get-CimInstance Win32_Service|Where-Object {$_.PathName -match ($parent+'|'+$run+'|'+$sourceSha)})
 $tasks=@(Get-ScheduledTask|Where-Object {
  $_.State -ne 'Disabled' -and (($_.Actions|ForEach-Object {
   $a=$_
   $exe=if($a.PSObject.Properties['Execute']){[string]$a.Execute}else{''}
   $args=if($a.PSObject.Properties['Arguments']){[string]$a.Arguments}else{''}
   $exe+' '+$args
  }) -join ' ') -match ($parent+'|'+$run+'|'+$sourceSha)
 })
 return [pscustomobject]@{Processes=$hits.Count;Services=$services.Count;ExactEnabledTasks=$tasks.Count}
}
function New-ArchiveAcl([bool]$Directory){
 if($Directory){$acl=New-Object Security.AccessControl.DirectorySecurity}else{$acl=New-Object Security.AccessControl.FileSecurity}
 $acl.SetOwner($adminSid)
 $acl.SetAccessRuleProtection($true,$false)
 foreach($sid in @($adminSid,$systemSid)){
  if($Directory){
   $r=New-Object Security.AccessControl.FileSystemAccessRule($sid,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)
  }else{
   $r=New-Object Security.AccessControl.FileSystemAccessRule($sid,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.AccessControlType]::Allow)
  }
  $acl.AddAccessRule($r)
 }
 return $acl
}
function Assert-ProtectedAcl([string]$Path,[bool]$Directory){
 Assert-NoReparse $Path
 $acl=Get-Acl -LiteralPath $Path
 $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
 $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
 if($owner -notin $trusted -or !$acl.AreAccessRulesProtected -or $rules.Count -ne 2){throw 'ARCHIVE_ACL_UNTRUSTED'}
 foreach($r in $rules){
  if($r.IdentityReference.Value -notin $trusted -or $r.IsInherited -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl){throw 'ARCHIVE_ACL_UNTRUSTED'}
 }
 if(@($rules|Select-Object -ExpandProperty IdentityReference|ForEach-Object Value|Sort-Object -Unique).Count -ne 2){throw 'ARCHIVE_PRINCIPAL_DUPLICATE'}
}
function Assert-ProgramDataParent {
 # No shared ACL change. Refuse if any non-admin principal can replace the
 # ProgramData child by delete-child or ACL/ownership mutation.
 foreach($path in @('C:\','C:\ProgramData')){
  Assert-NoReparse $path
  $acl=Get-Acl -LiteralPath $path
  $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  if($owner -notin (@($trusted)+@('S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464'))){throw 'ARCHIVE_PARENT_OWNER_UNTRUSTED'}
  $bad=[Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [Security.AccessControl.FileSystemRights]::Delete -bor [Security.AccessControl.FileSystemRights]::ChangePermissions -bor [Security.AccessControl.FileSystemRights]::TakeOwnership
  foreach($r in @($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))){
   if($r.AccessControlType -eq 'Allow' -and $r.IdentityReference.Value -notin $trusted -and ($r.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -eq 0 -and ($r.FileSystemRights -band $bad) -ne 0){throw 'ARCHIVE_PARENT_CAN_BE_REPLACED'}
  }
 }
}
function Ensure-ProtectedDirectory([string]$Path){
 if(!(Test-Path -LiteralPath $Path)){
  $null=[IO.Directory]::CreateDirectory($Path,(New-ArchiveAcl $true))
 }
 Assert-ProtectedAcl $Path $true
}
function Write-ProtectedOnce([string]$Path,[byte[]]$Bytes){
 if(Test-Path -LiteralPath $Path){
  Assert-ProtectedAcl $Path $false
  if((Hash-Bytes (Read-Bounded $Path)) -ne (Hash-Bytes $Bytes)){throw 'ARCHIVE_IMMUTABLE_CONFLICT'}
  return
 }
 # New file inherits the already protected directory's ACL. After the copy,
 # set the explicit ACL and owner. No ordinary user can enter the parent.
 # Never open an existing file for writing.
 $f=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{
  $f.Write($Bytes,0,$Bytes.Length);$f.Flush($true)
 }finally{$f.Dispose()}
 Set-Acl -LiteralPath $Path -AclObject (New-ArchiveAcl $false)
 Assert-ProtectedAcl $Path $false
 if((Hash-Bytes (Read-Bounded $Path)) -ne (Hash-Bytes $Bytes)){throw 'ARCHIVE_COPY_HASH_CHANGED'}
}

if($env:COMPUTERNAME -ne 'DELL'){throw 'EXACT_DELL_HOST_REQUIRED'}
Assert-NoReparse $source
Assert-ExactNames $source $names
$hashes=[ordered]@{};$data=@{}
foreach($name in ($names|Sort-Object)){
 $b=Read-Bounded (Join-Path $source $name)
 $hash=Hash-Bytes $b
 if($expected.ContainsKey($name) -and $hash -ne $expected[$name]){throw 'PINNED_HISTORICAL_HASH_MISMATCH'}
 $hashes[$name]=$hash;$data[$name]=$b
}
$process=Check-ProcessScope
if($process.Processes -ne 0 -or $process.Services -ne 0 -or $process.ExactEnabledTasks -ne 0){throw 'OLD_MANAGED_LAUNCHER_STILL_PRESENT'}
Assert-ProgramDataParent
if(!$ApplyArchive){
 [pscustomobject]@{Status='ARCHIVE_PREFLIGHT_PASS';ElevatedAdministrator=$elevated;PinnedFiles=7;TotalFiles=$names.Count;OldProcessCount=$process.Processes;OldServiceCount=$process.Services;ExactEnabledTaskCount=$process.ExactEnabledTasks;ProtectedArchiveCreated=$false;OldExecutionAdmissionRevoked=$false;ReleaseDecision='NO_GO'}|ConvertTo-Json -Compress
 return
}
if(!$elevated){throw 'EXISTING_ELEVATED_ADMINISTRATOR_REQUIRED'}
Ensure-ProtectedDirectory $archiveBase
Ensure-ProtectedDirectory $archive
foreach($name in ($names|Sort-Object)){Write-ProtectedOnce (Join-Path $archive $name) $data[$name]}
Assert-ExactNames $source $names
foreach($name in $names){
 if((Hash-Bytes (Read-Bounded (Join-Path $source $name))) -ne $hashes[$name]){throw 'ORIGINAL_CHANGED_DURING_ARCHIVE'}
 Assert-ProtectedAcl (Join-Path $archive $name) $false
}
$manifest=[ordered]@{kind='B00106_HISTORICAL_ARCHIVE_READBACK_V1';version=1;host='DELL';parentBridgeId=$parent;originalNativeRunId=$run;frozenSourceCommit=$sourceSha;files=$hashes;protectedArchiveAclVerified=$true;originalPreserved=$true;oldExecutionAdmissionRevoked=$false;grantsClaim=$false;grantsExecution=$false;grantsAck=$false;releaseDecision='NO_GO'}
$manifestBytes=(New-Object Text.UTF8Encoding($false)).GetBytes(($manifest|ConvertTo-Json -Depth 6 -Compress)+[char]10)
Write-ProtectedOnce (Join-Path $archive 'archive-manifest.json') $manifestBytes
Assert-ExactNames $archive (@($names)+@('archive-manifest.json'))
$process=Check-ProcessScope
if($process.Processes -ne 0 -or $process.Services -ne 0 -or $process.ExactEnabledTasks -ne 0){throw 'OLD_MANAGED_LAUNCHER_CHANGED'}
[pscustomobject]@{Status='PROTECTED_HISTORICAL_ARCHIVE_PASS';Archive=$archive;PinnedFiles=7;TotalFiles=$names.Count;ArchiveManifestSha256=(Hash-Bytes $manifestBytes);ProtectedArchiveAclVerified=$true;OriginalPreserved=$true;OldExecutionAdmissionRevoked=$false;ReleaseDecision='NO_GO'}|ConvertTo-Json -Compress
