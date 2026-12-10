"""LOCAL/CI QA only: verify PGDG signatures and extract three native PG17 packages.

No apt install, repository registration, service, system cluster or connector.
An existing verified root-owned Node24 executable is supplied by the QA runner.
"""
from pathlib import Path
import argparse
import datetime
import hashlib
import json
import gzip
import os
import re
import shutil
import subprocess
import urllib.parse
import urllib.request

FINGERPRINT = 'B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8'
REPO = 'https://apt.postgresql.org/pub/repos/apt/'
DIST = 'dists/noble-pgdg/'

def digest(data):
    return hashlib.sha256(data.encode('utf8') if isinstance(data,str) else data).hexdigest()

def command(args, **kwargs):
    p = subprocess.run([str(a) for a in args], capture_output=True, text=True,
                       timeout=kwargs.pop('timeout', 40), **kwargs)
    if p.returncode:
        raise RuntimeError('LOCAL_DEP_COMMAND_FAILED:' + Path(str(args[0])).name)
    return p.stdout

def announce(phase, **facts):
    print(json.dumps({'phase': phase, **facts}, sort_keys=True), flush=True)

def fetch(url, destination, limit):
    if destination.exists():
        data = destination.read_bytes()
        if not 0 < len(data) <= limit:
            raise RuntimeError('CACHED_DOWNLOAD_SIZE_INVALID')
        return data
    with urllib.request.urlopen(url, timeout=35) as response:
        host = urllib.parse.urlparse(response.geturl()).hostname
        if host not in ('apt.postgresql.org', 'www.postgresql.org', 'ftp.postgresql.org'):
            raise RuntimeError('OFFICIAL_DOWNLOAD_HOST_REQUIRED')
        size = 0
        with destination.open('xb') as out:
            while chunk := response.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise RuntimeError('OFFICIAL_DOWNLOAD_TOO_LARGE')
                out.write(chunk)
    return destination.read_bytes()

def deb_records(text):
    for block in text.split('\n\n'):
        record = {}
        for line in block.splitlines():
            if line and not line[0].isspace() and ': ' in line:
                name, value = line.split(': ', 1)
                record[name] = value
        if record:
            yield record

PG_GRAPH_JS = r"""
import {createRequire} from 'node:module';
import {readFileSync,realpathSync} from 'node:fs';
import {dirname,join} from 'node:path';
const graph=new Map();
function visit(name,parent){
 const require=createRequire(join(parent,'package.json'));let entry;
 try{entry=require.resolve(name+'/package.json')}catch{entry=require.resolve(name)}
 let dir=dirname(entry),meta;
 for(;;){try{meta=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));if(meta.name===name)break}catch{}
  const next=dirname(dir);if(next===dir)throw Error('DEPENDENCY_ROOT_NOT_FOUND');dir=next;}
 dir=realpathSync(dir);if(graph.has(name)){if(graph.get(name).version!==meta.version)throw Error('DEPENDENCY_VERSION_CONFLICT');return}
 graph.set(name,{name,version:meta.version,path:dir});
 for(const dep of Object.keys(meta.dependencies??{}))visit(dep,dir);
 for(const dep of Object.keys(meta.optionalDependencies??{})){try{visit(dep,dir)}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}}
}
visit('pg',process.argv[1]);
console.log(JSON.stringify([...graph.values()].sort((a,b)=>a.name.localeCompare(b.name))));
"""

def stage_source(args,node,root):
    # A trusted QA runner selects its checkout. Digests prove exact copying;
    # this operation does not approve, install or authenticate live source.
    if any(root.iterdir()):
        raise RuntimeError('EMPTY_QA_SOURCE_OUTPUT_REQUIRED')
    source_root = args.stage_source.resolve(strict=True)
    dependency_root = (args.dependency_source or source_root).resolve(strict=True)
    if args.pg_graph:
        graph = json.loads(args.pg_graph.read_text(encoding='utf8'))
    else:
        graph = json.loads(command([node,'--input-type=module','--eval',PG_GRAPH_JS,
                                    dependency_root/'artifacts/api-server']))
    if not isinstance(graph,list) or not 1 <= len(graph) <= 50:
        raise RuntimeError('BOUNDED_PG_TEST_DEPENDENCY_GRAPH_REQUIRED')
    source = {}
    wanted = [source_root/'package.json',source_root/'artifacts/api-server/package.json']
    for base in [source_root/'artifacts/api-server/src/lib',source_root/'scripts/dev']:
        wanted.extend(p for p in base.rglob('*') if p.is_file() and
                      p.suffix in ['.mjs','.js','.json','.py','.sql','.ts'])
    def copy_file(origin,target):
        if origin.is_symlink():
            raise RuntimeError('QA_SOURCE_FILE_LINK_FORBIDDEN')
        raw = origin.read_bytes()
        target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as out:
            out.write(raw)
        os.chmod(target,0o444)
        return raw
    for path in sorted(set(wanted)):
        rel = path.relative_to(source_root)
        raw = copy_file(path,root/rel)
        source[str(rel)] = {'sha256':digest(raw),'bytes':len(raw)}
    packages = {}
    for record in graph:
        if not isinstance(record,dict) or set(record) != {'name','version','path'}:
            raise RuntimeError('EXACT_DEPENDENCY_GRAPH_RECORD_REQUIRED')
        name = record['name']
        if not isinstance(name,str) or not re.fullmatch(r'(?:@[a-z0-9_.-]+/)?[a-z0-9_.-]+',name) or '..' in Path(name).parts or name in packages:
            raise RuntimeError('EXACT_DEPENDENCY_NAME_REQUIRED')
        value = record['path']
        # Public graph from a DELL Windows resolver is reusable in WSL.
        if isinstance(value,str) and value.startswith('C:\\'):
            value = '/mnt/c/'+value[3:].replace('\\','/')
        origin = Path(value).resolve(strict=True)
        if not any(origin.is_relative_to(base) for base in
                   [dependency_root/'node_modules',dependency_root/'artifacts/api-server/node_modules']):
            raise RuntimeError('EXISTING_REPOSITORY_TEST_CACHE_REQUIRED')
        metadata = json.loads((origin/'package.json').read_text(encoding='utf8'))
        if metadata.get('name') != name or metadata.get('version') != record['version']:
            raise RuntimeError('DEPENDENCY_METADATA_CHANGED')
        files = {}
        for item in origin.rglob('*'):
            rel = item.relative_to(origin)
            if 'node_modules' in rel.parts or not item.is_file():
                continue
            raw = copy_file(item,root/'artifacts/api-server/node_modules'/name/rel)
            files[str(rel)] = digest(raw)
        if not files or 'package.json' not in files:
            raise RuntimeError('COMPLETE_TEST_PACKAGE_REQUIRED')
        packages[name] = {'version':record['version'],'files':files}
    if 'pg' not in packages:
        raise RuntimeError('PG_TEST_DRIVER_REQUIRED')
    for rel,facts in source.items():
        if digest((source_root/rel).read_bytes()) != facts['sha256'] or digest((root/rel).read_bytes()) != facts['sha256']:
            raise RuntimeError('SOURCE_CHANGED_DURING_QA_COPY')
    manifest = {'kind':'B00106_ROOT_OWNED_PUBLIC_SOURCE_QA_COPY','root':str(root),
      'sourceWorktree':str(source_root),'source':source,'pgTestDependencies':packages,
      'dependencySource':str(dependency_root),
      'pgGraphOrigin':'supplied-public-resolver-file' if args.pg_graph else 'owned-node24-resolver',
      'sourceUnchangedDuringCopy':True,'liveArtifactsCopied':False,'systemPackagesInstalled':False}
    raw = (json.dumps(manifest,sort_keys=True,indent=2)+'\n').encode()
    with (root/'qa-source-manifest.json').open('xb') as out:
        out.write(raw)
    os.chmod(root/'qa-source-manifest.json',0o444)
    for directory in sorted((p for p in root.rglob('*') if p.is_dir()),key=lambda p:len(p.parts),reverse=True):
        os.chmod(directory,0o555)
    os.chmod(root,0o555)
    announce('ROOT_OWNED_QA_SOURCE_READY',root=str(root),manifest=str(root/'qa-source-manifest.json'),
             sourceManifestSha256=digest(raw),sourceFiles=len(source),pgPackages=len(packages))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--stage-source', type=Path, help='Copy fixed source/test dirs and only the pg dependency graph; no downloads')
    parser.add_argument('--dependency-source', type=Path, help='Existing repository pg cache; defaults to --stage-source')
    parser.add_argument('--pg-graph', type=Path, help='Optional public Windows resolver graph for WSL staging')
    args = parser.parse_args()
    if os.geteuid() != 0 or os.uname().machine != 'x86_64':
        raise RuntimeError('EXACT_LINUX_ROOT_QA_PREPARATION_REQUIRED')
    if shutil.disk_usage('/var/tmp').free < 1024 * 1024 * 1024:
        raise RuntimeError('INSUFFICIENT_LOCAL_QA_DISK')
    root = args.output
    namespace = r'b00106-(?:linux-bound|live-binding)-'+('source' if args.stage_source else 'deps')+r'-[a-zA-Z0-9_-]{6,80}'
    if root.parent != Path('/var/tmp') or not re.fullmatch(namespace,root.name):
        raise RuntimeError('EXACT_TASK_TEMP_NAMESPACE_REQUIRED')
    root.mkdir(mode=0o755,exist_ok=True)
    if root.is_symlink() or root.resolve() != root or root.stat().st_uid != 0 or root.stat().st_mode & 0o022:
        raise RuntimeError('ROOT_OWNED_QA_DIRECTORY_REQUIRED')
    node = args.node
    if not node.is_absolute() or node.resolve() != node:
        raise RuntimeError('CANONICAL_NODE_PATH_REQUIRED')
    for path in [node,*node.parents]:
        stat = path.lstat()
        sticky = path in [Path('/tmp'),Path('/var/tmp')] and stat.st_mode & 0o1000
        if path.is_symlink() or stat.st_uid != 0 or stat.st_gid != 0 or (stat.st_mode & 0o022 and not sticky):
            raise RuntimeError('ROOT_OWNED_NODE24_REQUIRED')
    if not node.is_file() or not os.access(node,os.X_OK):
        raise RuntimeError('NODE24_EXECUTABLE_REQUIRED')
    node_version = command([node,'--version']).strip()
    if not re.fullmatch(r'v24\.\d+\.\d+',node_version):
        raise RuntimeError('SUPPORTED_NODE24_REQUIRED')
    if args.stage_source:
        stage_source(args,node,root)
        return
    if args.pg_graph or args.dependency_source:
        raise RuntimeError('STAGING_OPTIONS_REQUIRE_SOURCE_MODE')
    announce('QA_EXTRACTION_ROOT_READY', directory=str(root))
    downloads = root / 'downloads'
    downloads.mkdir(mode=0o755, exist_ok=True)
    accounts = {p: digest(Path(p).read_bytes()) for p in ['/etc/passwd', '/etc/group']}
    packages_before = command(['dpkg-query','-W'])
    manifest = {'kind':'B00106_LOCAL_NATIVE_PG17_QA_DEPENDENCIES', 'root':str(root),
                'systemInstallPerformed':False, 'serviceStarted':False,
                'databaseStarted':False, 'accountsBefore':accounts,
                'systemPackageInventorySha256Before':digest(packages_before)}
    manifest['node'] = {'version':node_version,'path':str(node),
                        'executableSha256':digest(node.read_bytes()),
                        'versionAndRootOwnershipChecked':True,
                        'distributionDownloadVerifiedByThisHelper':False}

    gnupg = root/'gnupg'
    gnupg.mkdir(mode=0o700, exist_ok=True)
    key = fetch('https://www.postgresql.org/media/keys/ACCC4CF8.asc',
                downloads/'pgdg.asc', 65536)
    shown = command(['gpg','--homedir',gnupg,'--batch','--with-colons','--show-keys',downloads/'pgdg.asc'])
    primary = next((line.split(':')[9] for line in shown.splitlines() if line.startswith('fpr:')), None)
    if primary != FINGERPRINT:
        raise RuntimeError('PGDG_SIGNING_FINGERPRINT_MISMATCH')
    keyring = root/'pgdg.gpg'
    if not keyring.exists():
        command(['gpg','--homedir',gnupg,'--batch','--dearmor','--output',keyring,downloads/'pgdg.asc'])
    release_bytes = fetch(REPO+DIST+'InRelease', downloads/'InRelease', 500000)
    verified = command(['gpgv','--homedir',gnupg,'--status-fd','1','--keyring',keyring,downloads/'InRelease'])
    if not any(line.startswith('[GNUPG:] VALIDSIG '+FINGERPRINT+' ') for line in verified.splitlines()):
        raise RuntimeError('EXACT_PGDG_RELEASE_SIGNATURE_REQUIRED')
    signed = release_bytes.decode('utf-8')
    clear = signed.split('\n\n', 1)[1].split('-----BEGIN PGP SIGNATURE-----', 1)[0]
    clear = '\n'.join(line[2:] if line.startswith('- ') else line for line in clear.splitlines())
    if not re.search(r'^Codename: noble-pgdg$', clear, re.M):
        raise RuntimeError('EXACT_NOBLE_RELEASE_REQUIRED')
    hashes = {}
    in_sha = False
    for line in clear.splitlines():
        if line == 'SHA256:':
            in_sha = True
            continue
        if in_sha and line and not line[0].isspace():
            break
        if in_sha and line.strip():
            h, size, filename = line.split()
            hashes[filename] = (h, int(size))
    records = []
    indices = []
    for component in ['17', 'main']:
        name = component+'/binary-amd64/Packages.gz'
        if name not in hashes:
            raise RuntimeError('SIGNED_PACKAGE_INDEX_REQUIRED')
        expected_hash, expected_size = hashes[name]
        data = fetch(REPO+DIST+name, downloads/(component+'-Packages.gz'), 15*1024*1024)
        if len(data) != expected_size or digest(data) != expected_hash:
            raise RuntimeError('SIGNED_PACKAGE_INDEX_HASH_MISMATCH')
        entries = list(deb_records(gzip.decompress(data).decode('utf8')))
        records.extend((component, r) for r in entries)
        indices.append({'component':component,'sha256':expected_hash,'bytes':expected_size})
    selected = []
    for package in ['postgresql-17', 'postgresql-client-17', 'libpq5']:
        matches = [(component, r) for component, r in records
                   if r.get('Package') == package and r.get('Architecture') == 'amd64'
                   and re.fullmatch(r'17\.\d+-[A-Za-z0-9.+~_-]*pgdg24\.04\+[0-9]+',r.get('Version',''))]
        if package == 'libpq5':
            matches = [(component, r) for component, r in matches if component == '17']
        if matches:
            version = matches[0][1]['Version']
            for _,rec in matches[1:]:
                compared = subprocess.run(['dpkg','--compare-versions',rec['Version'],'gt',version],
                                          capture_output=True,timeout=5)
                if compared.returncode not in [0,1]:
                    raise RuntimeError('SIGNED_PACKAGE_VERSION_COMPARISON_FAILED')
                if compared.returncode == 0:
                    version = rec['Version']
            matches = [(component,r) for component,r in matches if r['Version'] == version]
        distinct = {r['SHA256']:(component, r) for component, r in matches}
        if len(distinct) != 1:
            raise RuntimeError('EXACT_PG17_PACKAGE_NOT_UNIQUE:'+package)
        selected.append(next(iter(distinct.values())))
    if len({rec['Version'] for _,rec in selected}) != 1:
        raise RuntimeError('PG17_PACKAGE_VERSION_SET_MISMATCH')
    extracted = root/'pg17-extracted'
    extracted.mkdir(mode=0o755, exist_ok=True)
    package_evidence = []
    for component, rec in selected:
        filename = rec['Filename']
        if not filename.startswith('pool/') or '..' in Path(filename).parts or not filename.endswith('_amd64.deb'):
            raise RuntimeError('SIGNED_PACKAGE_PATH_INVALID')
        target = downloads/Path(filename).name
        data = fetch(REPO+filename, target, 64*1024*1024)
        if digest(data) != rec['SHA256'] or len(data) != int(rec['Size']):
            raise RuntimeError('DEB_SHA256_MISMATCH')
        info = command(['dpkg-deb','--field',target,'Package','Version','Architecture'])
        if ('Package: '+rec['Package']) not in info or ('Version: '+rec['Version']) not in info or 'Architecture: amd64' not in info:
            raise RuntimeError('DEB_IDENTITY_MISMATCH')
        command(['dpkg-deb','--extract',target,extracted])
        package_evidence.append({'package':rec['Package'],'version':rec['Version'],
          'url':REPO+filename,'sha256':rec['SHA256'],'bytes':len(data),'indexComponent':component,
          'dependencies':rec.get('Depends')})
        announce('PG_PACKAGE_VERIFIED_EXTRACTED',package=rec['Package'],version=rec['Version'],sha256=rec['SHA256'])
    pg_bin = extracted/'usr/lib/postgresql/17/bin'
    library_path = str(extracted/'usr/lib/x86_64-linux-gnu')
    env = {**os.environ, 'LD_LIBRARY_PATH':library_path}
    binaries = {}
    for name in ['postgres','pg_ctl','initdb','psql']:
        path = pg_bin/name
        linked = command(['ldd',path],env=env)
        if 'not found' in linked:
            raise RuntimeError('EXTRACTED_PG_DEPENDENCY_MISSING:'+name)
        version = command([path,'--version'],env=env).strip()
        if not re.search(r'\b17\.\d+\b',version):
            raise RuntimeError('EXACT_PG17_VERSION_REQUIRED')
        binaries[name] = {'sha256':digest(path.read_bytes()),'version':version}
    if command(['dpkg-query','-W']) != packages_before:
        raise RuntimeError('SYSTEM_PACKAGE_STATE_CHANGED')
    if {p:digest(Path(p).read_bytes()) for p in accounts} != accounts:
        raise RuntimeError('SYSTEM_ACCOUNTS_CHANGED')
    manifest.update({'postgresBin':str(pg_bin),'postgresLibraryPath':library_path,
      'postgresSharePath':str(extracted/'usr/share/postgresql/17'),
      'pgdgSigningFingerprint':FINGERPRINT,'inReleaseSha256':digest(release_bytes),
      'pgdgPublicKeySha256':digest(key),'packageIndices':indices,
      'packages':package_evidence,'postgresBinaries':binaries,
      'accountsUnchanged':True,'systemPackagesUnchanged':True,'allNativeDependenciesResolved':True,
      'completedAtUtc':datetime.datetime.now(datetime.timezone.utc).isoformat()})
    with (root/'pg17-dependency-manifest.json').open('x') as out:
        out.write(json.dumps(manifest,indent=2)+'\n')
    announce('PORTABLE_QA_DEPENDENCIES_READY',root=str(root),node=str(node),postgresBin=str(pg_bin),
             postgresLibraryPath=library_path,manifest=str(root/'pg17-dependency-manifest.json'))

if __name__ == '__main__':
    main()
