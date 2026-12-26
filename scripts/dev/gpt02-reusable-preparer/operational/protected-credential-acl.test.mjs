import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {openSync,closeSync,constants} from 'node:fs';
import {verifySystemdCredentialAcl} from './protected-credential-acl.mjs';

const helper=fileURLToPath(new URL('./systemd-credential-acl.py',import.meta.url));
const python=`import os, runpy, stat, struct, sys
from types import SimpleNamespace
from unittest.mock import patch
m=runpy.run_path(sys.argv[1],run_name="fixture")
exact=m["exact_acl"]; protected=m["protected_fd"]
uid=61111; invalid=0xffffffff
def acl(perm=4, user=uid, group=0, other=0, mask=None, extra=()):
    entries=[(1,perm,invalid),(2,perm,user),(4,group,invalid),(16,perm if mask is None else mask,invalid),(32,other,invalid),*extra]
    return struct.pack("<I",2)+b"".join(struct.pack("<HHI",*e) for e in entries)
assert exact(acl(),4,uid)
assert exact(acl(5),5,uid)
for bad in [acl(user=uid+1),acl(group=4),acl(other=4),acl(perm=6),acl(mask=6),acl(extra=[(2,4,uid+1)]),acl(extra=[(8,4,42)]),acl()[:-1],bytes([3])+acl()[1:]]:
    assert not exact(bad,4,uid)
def check(mode=stat.S_IFREG|0o440,owner=0,group=0,links=1,readonly=True,raw=None,dir=False):
    s=SimpleNamespace(st_mode=mode,st_uid=owner,st_gid=group,st_nlink=links)
    v=SimpleNamespace(f_flag=os.ST_RDONLY if readonly else 0)
    with patch("os.fstat",return_value=s),patch("os.fstatvfs",return_value=v),patch("os.getxattr",return_value=raw if raw is not None else acl(5 if dir else 4)):
        return protected(4,0o550 if dir else 0o440,5 if dir else 4,dir,uid)
assert check()
assert check(mode=stat.S_IFDIR|0o550,dir=True)
assert not check(mode=stat.S_IFREG|0o444)
assert not check(mode=stat.S_IFREG|0o460)
assert not check(owner=uid)
assert not check(group=uid)
assert not check(links=2)
assert not check(readonly=False)
assert not check(raw=acl(group=4))
assert not check(mode=stat.S_IFDIR|0o440)
assert not check(mode=stat.S_IFDIR|0o550,dir=True,readonly=False)
assert not check(mode=stat.S_IFDIR|0o550,dir=True,raw=acl(5,other=5))
with patch("os.geteuid",return_value=0),patch("sys.argv",["helper"]):
    assert m["main"]()==1
print("ACL_FIXTURE_CONTRACT_PASS")
`;
test('systemd ACL compatibility preserves exact UID, no group/other access, read-only and single-link requirements',()=>{
 const r=spawnSync('/usr/bin/python3',['-I','-S','-c',python,helper],{encoding:'utf8',timeout:5000});
 assert.equal(r.error,undefined);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/ACL_FIXTURE_CONTRACT_PASS/);
});
test('ordinary non-credential file descriptors are denied by native helper',()=>{
 const dir=openSync(new URL('.',import.meta.url),constants.O_RDONLY|constants.O_DIRECTORY);
 const file=openSync(new URL('./protected-credential-acl.mjs',import.meta.url),constants.O_RDONLY);
 try{assert.equal(verifySystemdCredentialAcl(dir,file),false)}finally{closeSync(file);closeSync(dir)}
});
