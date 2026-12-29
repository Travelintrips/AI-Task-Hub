// Source-only compatibility candidate: prove exact systemd named-user ACL
// on the already-open descriptors, without reading credential contents.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const helper=fileURLToPath(new URL('./systemd-credential-acl.py',import.meta.url));
export function verifySystemdCredentialAcl(directoryFd,fileFd){
 const r=spawnSync('/usr/bin/python3',['-I','-S',helper],{
  stdio:['ignore','ignore','ignore',directoryFd,fileFd],timeout:1000,env:{PATH:'/usr/bin:/bin'}
 });
 return !r.error&&r.status===0&&r.signal===null;
}
