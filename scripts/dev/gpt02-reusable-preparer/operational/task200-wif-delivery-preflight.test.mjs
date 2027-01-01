import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,mkdirSync,readFileSync,writeFileSync,chmodSync,renameSync,symlinkSync,unlinkSync,linkSync,rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { verifyTask200WifDelivery, verifyTask200WifDeliveryFixture, verifyTask200WifMountFixture } from "./task200-wif-delivery-preflight.mjs";
const roles=["owner","issuer","grant","writer"];
const openssl=args=>execFileSync("openssl",args,{stdio:["ignore","ignore","ignore"]});
test("synthetic four-role tmpfs delivery, exact chain/key/CN, bounded custody; no live secrets",()=>{
 if(process.getuid?.()!==0)throw Error("isolated root fixture required");
 const root=mkdtempSync("/dev/shm/task200-wif-fixture-");
 const caDir=mkdtempSync("/dev/shm/task200-wif-ca-fixture-");
 const prior=process.env.NODE_ENV;process.env.NODE_ENV="test";
 try{
  chmodSync(root,0o700);chmodSync(caDir,0o700);
  const caKey=caDir+"/ca-key.pem",caPem=caDir+"/ca.pem";
  openssl(["req","-x509","-newkey","rsa:2048","-nodes","-keyout",caKey,"-out",caPem,"-days","2","-subj","/CN=Task200 synthetic fixture root","-addext","basicConstraints=critical,CA:TRUE"]);
  chmodSync(caKey,0o600);chmodSync(caPem,0o600);
  const ext=caDir+"/leaf.ext";writeFileSync(ext,"[leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=clientAuth\n",{mode:0o600});
  const caConfig=caDir+"/ca.cnf",index=caDir+"/index.txt",serial=caDir+"/serial";
  writeFileSync(index,"",{mode:0o600});writeFileSync(serial,"01\n",{mode:0o600});
  writeFileSync(caConfig,`[ca]\ndefault_ca=fixture_ca\n[fixture_ca]\ndatabase=${index}\nnew_certs_dir=${caDir}\nserial=${serial}\ndefault_md=sha256\npolicy=fixture_policy\nunique_subject=no\n[fixture_policy]\ncommonName=supplied\n`,{mode:0o600});
  const nowMs=Date.now(),leafStart=nowMs-10000,leafEnd=nowMs+30*60*1000;
  const x509Date=ms=>new Date(ms).toISOString().replace(/[-:T]/g,"").replace(/\.\d{3}Z$/,"Z");
  function makeLeaf(role,keyPath,certPath,start=leafStart,end=leafEnd){
   const req=caDir+"/"+role+".csr";
   openssl(["req","-new","-key",keyPath,"-out",req,"-subj","/CN=task200-"+role+"-rpc"]);
   openssl(["ca","-batch","-notext","-config",caConfig,"-cert",caPem,"-keyfile",caKey,"-in",req,
     "-startdate",x509Date(start),"-enddate",x509Date(end),"-out",certPath,"-extfile",ext,"-extensions","leaf"]);
   chmodSync(certPath,0o600);
  }
  for(const role of roles){const dir=root+"/"+role;mkdirSync(dir,{mode:0o700});
   openssl(["genpkey","-algorithm","RSA","-pkeyopt","rsa_keygen_bits:2048","-out",dir+"/client-key.pem"]);
   chmodSync(dir+"/client-key.pem",0o600);makeLeaf(role,dir+"/client-key.pem",dir+"/client.pem");
  }
  const rootCertificatePem=readFileSync(caPem,"utf8");
  const expectedRootSha256=new X509Certificate(rootCertificatePem).fingerprint256.replaceAll(":","").toLowerCase();
  const ends=roles.map(r=>Date.parse(new X509Certificate(readFileSync(root+"/"+r+"/client.pem","utf8")).validTo));
  const windowEndsAtMs=Math.max(...ends)+1000;
  const params={rootCertificatePem,expectedRootSha256,windowEndsAtMs,nowMs};
  const check=()=>verifyTask200WifDeliveryFixture(root,params);
  const pass=check();assert.equal(pass.preflight,"PASS");assert.equal(pass.roles.length,4);
  assert.equal(new Set(pass.roles.map(r=>r.publicKeySha256)).size,4);
  assert.equal(pass.rootSha256,expectedRootSha256);assert.equal(pass.dedicatedNoSwapMount,false);
  assert.throws(()=>verifyTask200WifDelivery({...params})); // no synthetic pin or clock accepted by production entry point
  assert.equal(pass.authorizationGranted,false);assert.equal(pass.credentialsProvisioned,false);assert.equal(pass.dispatchPermitted,false);
  for(const bad of [{expectedRootSha256:"0".repeat(64)},{windowEndsAtMs:nowMs},{windowEndsAtMs:nowMs+2*60*60*1000},
     {windowEndsAtMs:nowMs+1000},{nowMs:Math.max(...ends)+10000,windowEndsAtMs:Math.max(...ends)+20000}]){
    assert.throws(()=>verifyTask200WifDeliveryFixture(root,{...params,...bad}));
  }
  assert.throws(()=>verifyTask200WifDeliveryFixture("/tmp/task200-wif-fixture-not-real",params));
  const owner=root+"/owner",key=owner+"/client-key.pem",cert=owner+"/client.pem";
  chmodSync(root,0o750);assert.throws(check);chmodSync(root,0o700);
  chmodSync(key,0o640);assert.throws(check);chmodSync(key,0o600);
  renameSync(key,key+".saved");assert.throws(check);renameSync(key+".saved",key);
  renameSync(cert,cert+".saved");symlinkSync(cert+".saved",cert);assert.throws(check);unlinkSync(cert);renameSync(cert+".saved",cert);
  linkSync(key,key+".hardlink");assert.throws(check);unlinkSync(key+".hardlink");
  renameSync(owner,owner+".saved");symlinkSync(owner+".saved",owner);assert.throws(check);unlinkSync(owner);renameSync(owner+".saved",owner);
  // Same key but forged/wrong role binding is rejected; root valid alone is insufficient.
  renameSync(cert,cert+".saved");writeFileSync(cert,readFileSync(root+"/issuer/client.pem"),{mode:0o600});
  assert.throws(check);unlinkSync(cert);renameSync(cert+".saved",cert);
  // A valid certificate with just 30 minutes remaining can still have had an
  // overlong lifetime. Reject even when its expiry fits the review window.
  renameSync(cert,cert+".saved");makeLeaf("owner",key,cert,nowMs-2*60*60*1000,leafEnd);
  assert.throws(check,/CERTIFICATE_LIFETIME/);unlinkSync(cert);renameSync(cert+".saved",cert);
  // Correct role CN but key reused across roles must still fail.
  renameSync(key,key+".saved");renameSync(cert,cert+".saved");
  writeFileSync(key,readFileSync(root+"/issuer/client-key.pem"),{mode:0o600});makeLeaf("owner",key,cert);
  assert.throws(check);unlinkSync(key);unlinkSync(cert);renameSync(key+".saved",key);renameSync(cert+".saved",cert);
  assert.equal(check().preflight,"PASS");
 }finally{
  rmSync(root,{recursive:true,force:true});rmSync(caDir,{recursive:true,force:true});
  if(prior===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=prior;
 }
});

test("dedicated no-swap mount metadata is exact and fails closed",()=>{
 const prior=process.env.NODE_ENV;process.env.NODE_ENV="test";
 try {
   const fdinfo="pos:\t0\nflags:\t02100000\nmnt_id:\t42\nino:\t1\n";
   const row="42 10 0:90 / /run/task200-wif-delivery rw,nosuid,nodev,noexec,relatime - tmpfs tmpfs rw,size=1024k,mode=700,noswap\n";
   assert.equal(verifyTask200WifMountFixture(fdinfo,row),"42");
   for(const bad of [
       row.replace(",noswap",""),row.replace("noswap","noswapfoo"),
       row.replace("/run/task200-wif-delivery","/run"),
       row.replace("0:90 / ","0:90 /subdir "),
       row.replace(" - tmpfs "," - ext4 "),row.replace(",noexec",""),
       row.replace("42 10","43 10"),row+row]){
     assert.throws(()=>verifyTask200WifMountFixture(fdinfo,bad));
   }
   assert.throws(()=>verifyTask200WifMountFixture("pos: 0\n",row));
   assert.throws(()=>verifyTask200WifMountFixture(fdinfo+"mnt_id: 42\n",row));
 }finally {if(prior===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=prior;}
});
