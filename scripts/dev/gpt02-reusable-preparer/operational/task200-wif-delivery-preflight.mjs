import {assertTask200ProcessContainment} from './task200-process-guard.mjs';
// Source-only verification of the proposed protected WIF handoff.
// This module never creates/delivers keys, contacts a provider, starts services,
// enables roles, writes release approval or grants prepare/dispatch authority.
import { constants, openSync, closeSync, fstatSync, readFileSync, statfsSync } from "node:fs";
import { X509Certificate, createPrivateKey, createHash } from "node:crypto";
import { task200WifIdentity, createTask200WifAccessToken } from "./task200-wif-secret-reader.mjs";

const ROLES = ["owner", "issuer", "grant", "writer"];
const DELIVERY_ROOT = "/run/task200-wif-delivery";
// Existing independently recorded Task200 WIF root pin (Issue #604/#626).
// Any real root rotation needs a separately reviewed source update.
const EXPECTED_ROOT_SHA256 = "6f519d225ef94be57b8594ad83608562784f0f78095901e7976ee2f40ee8b332";
const TMPFS = 0x01021994;
const deny = code => { throw Error("TASK200_WIF_DELIVERY_" + code); };
const fdPath = fd => "/proc/self/fd/" + fd;
const noFollow = constants.O_RDONLY | constants.O_NOFOLLOW;
const mode = st => st.mode & 0o7777;
function safeClose(fd) { if (fd !== undefined) closeSync(fd); }
function directory(path, parent = false, fixture = false) {
  const fd = openSync(path, noFollow | constants.O_DIRECTORY);
  try {
    const st = fstatSync(fd);
    if (!st.isDirectory() || st.uid !== 0 ||
        (parent ? (!fixture && (mode(st) & 0o022) !== 0) : mode(st) !== 0o700)) deny("DIRECTORY_PROTECTION");
    if (statfsSync(fdPath(fd)).type !== TMPFS) deny("NOT_TMPFS");
    return fd;
  } catch (e) { safeClose(fd); throw e; }
}
// Bind the open descriptor to its mount ID, not a caller-supplied pathname.
function parseMountId(fdinfo) {
  const matches=Array.from(fdinfo.matchAll(/^mnt_id:[ \t]*([0-9]+)[ \t]*$/gm));
  if(matches.length!==1)deny("MOUNT_ID");
  return matches[0][1];
}
function requireDedicatedNoSwapMount(mountinfo,mountId,root) {
  const rows=mountinfo.split("\n").filter(line=>line.split(" ")[0]===mountId);
  if(rows.length!==1)deny("MOUNT_ID");
  const fields=rows[0].split(" "),sep=fields.indexOf("-");
  if(sep<6||fields.length!==sep+4||fields[3]!=="/"||fields[4]!==root||
    fields[sep+1]!=="tmpfs")deny("DEDICATED_MOUNT_REQUIRED");
  const vfs=new Set(fields[5].split(",")),superOpts=new Set(fields[sep+3].split(","));
  for(const opt of ["rw","nosuid","nodev","noexec"])if(!vfs.has(opt))deny("MOUNT_PROTECTION");
  // Linux exposes tmpfs noswap as a superblock option, not simply file mode.
  if(!superOpts.has("noswap"))deny("SWAP_NOT_PROTECTED");
  return mountId;
}
const mountIdFor=fd=>parseMountId(readFileSync("/proc/self/fdinfo/"+fd,"utf8"));
function requireSameMount(fd,expected) {
  if(expected!==undefined&&mountIdFor(fd)!==expected)deny("CROSS_MOUNT");
}
function readProtected(dirfd, name, maxBytes, expectedMountId) {
  const fd=openSync(fdPath(dirfd)+"/"+name,noFollow | constants.O_NONBLOCK);
  try {
    requireSameMount(fd,expectedMountId);
    const before=fstatSync(fd);
    if(!before.isFile()||before.uid!==0||mode(before)!==0o600||before.nlink!==1||before.size<1||before.size>maxBytes||
      statfsSync(fdPath(fd)).type!==TMPFS)deny("FILE_PROTECTION");
    const bytes=readFileSync(fd);
    const after=fstatSync(fd);
    if(bytes.length!==before.size||before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||
      before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)deny("FILE_CHANGED");
    try{return bytes.toString("utf8")}finally{bytes.fill(0)}
  } finally {safeClose(fd)}
}
function rootAnchor(rootCertificatePem, expectedRootSha256,now) {
  if(typeof rootCertificatePem!=="string"||! /^[a-f0-9]{64}$/i.test(expectedRootSha256||""))deny("ROOT_PIN_REQUIRED");
  const ca=new X509Certificate(rootCertificatePem);
  if(!ca.ca||!ca.verify(ca.publicKey)||ca.fingerprint256.replaceAll(":","").toLowerCase()!==expectedRootSha256.toLowerCase()||
     Date.parse(ca.validFrom)>now||Date.parse(ca.validTo)<=now)deny("ROOT_PIN_MISMATCH");
  return ca;
}
function verifyFromRoot(root, params, fixture) {
  const now=params.nowMs ?? Date.now(),end=params.windowEndsAtMs;
  // A handoff may be inspected only within an independently approved bounded
  // window; this check is not itself proof that the approval is authentic.
  if(!Number.isFinite(now)||!Number.isFinite(end)||end<=now||end-now>60*60*1000)deny("WINDOW");
  const ca=rootAnchor(params.rootCertificatePem,params.expectedRootSha256,now);
  if(Date.parse(ca.validTo)<end)deny("ROOT_WINDOW");
  let parentFd,rootFd,deliveryMountId;
  const fingerprints=new Set(),publicKeys=new Set(),verified=[];
  try{
    // The production delivery path is fixed; the test path is disposable.
    const idx=root.lastIndexOf("/");
    parentFd=directory(root.slice(0,idx),true,fixture);
    rootFd=directory(fdPath(parentFd)+"/"+root.slice(idx+1));
    if(!fixture) {
      deliveryMountId=mountIdFor(rootFd);
      requireDedicatedNoSwapMount(readFileSync("/proc/self/mountinfo","utf8"),deliveryMountId,root);
      if(deliveryMountId===mountIdFor(parentFd))deny("DEDICATED_MOUNT_REQUIRED");
    }
    for(const role of ROLES){
      task200WifIdentity(role);
      let roleFd;
      try {
        roleFd=directory(fdPath(rootFd)+"/"+role);
        requireSameMount(roleFd,deliveryMountId);
        const certificatePem=readProtected(roleFd,"client.pem",32768,deliveryMountId);
        const privateKeyPem=readProtected(roleFd,"client-key.pem",8192,deliveryMountId);
        // Reuse the existing WIF identity/key/time validator. Merely constructing
        // this closure performs no STS call and never requests a token.
        createTask200WifAccessToken({role,certificatePem,privateKeyPem,clock:()=>now,
          transport:async()=>{deny("TRANSPORT_FORBIDDEN_IN_PREFLIGHT")}});
        const cert=new X509Certificate(certificatePem),key=createPrivateKey(privateKeyPem);
        const certStart=Date.parse(cert.validFrom),certEnd=Date.parse(cert.validTo);
        // A near-expiry long-lived leaf is not a newly bounded credential.
        if(!Number.isFinite(certStart)||!Number.isFinite(certEnd)||certStart>now||
          certEnd<=now||certEnd> end||certEnd-certStart>60*60*1000)deny("CERTIFICATE_LIFETIME");
        if(!cert.checkIssued(ca)||!cert.verify(ca.publicKey)||cert.ca||
          !Array.isArray(cert.keyUsage)||cert.keyUsage.length!==1||cert.keyUsage[0]!=="1.3.6.1.5.5.7.3.2"||
          !cert.checkPrivateKey(key))deny("CHAIN_OR_WINDOW");
        const fp=cert.fingerprint256.replaceAll(":","").toLowerCase();
        const publicFp=createHash("sha256").update(cert.publicKey.export({type:"spki",format:"der"})).digest("hex");
        if(fingerprints.has(fp)||publicKeys.has(publicFp))deny("CROSS_ROLE_REUSE");
        fingerprints.add(fp);publicKeys.add(publicFp);
        verified.push({role,certificateSha256:fp,publicKeySha256:publicFp,validUntil:cert.validTo});
      }finally{safeClose(roleFd)}
    }
  }finally{safeClose(rootFd);safeClose(parentFd)}
  return Object.freeze({preflight:"PASS",roles:verified,protectedTmpfs:true,dedicatedNoSwapMount:!fixture,rootSha256:ca.fingerprint256.replaceAll(":","").toLowerCase(),observedAt:new Date(now).toISOString(),windowEndsAt:new Date(end).toISOString(),
    authorizationGranted:false,credentialsProvisioned:false,releaseAuthorized:false,dispatchPermitted:false});
}

/** Called only after a real protected delivery exists and the root pin and
 * time window have been independently verified by the authorized operator.
 * Never prints, persists, or returns key/certificate payloads. Only public
 * fingerprints are returned for the independent loaded-credential readback. */
export function verifyTask200WifDelivery(params){
  if(!params||Object.keys(params).sort().join(",")!=="rootCertificatePem,windowEndsAtMs")deny("OPERATOR_INPUT");
  assertTask200ProcessContainment();
  return verifyFromRoot(DELIVERY_ROOT,{rootCertificatePem:params.rootCertificatePem,
    expectedRootSha256:EXPECTED_ROOT_SHA256,windowEndsAtMs:params.windowEndsAtMs,nowMs:Date.now()},false);
}
/** Source-only synthetic tests. This function cannot inspect the live path. */
export function verifyTask200WifDeliveryFixture(root,params){
  if(process.env.NODE_ENV!=="test"||!/^\/dev\/shm\/task200-wif-fixture-[a-zA-Z0-9]+$/.test(root))deny("FIXTURE_SCOPE");
  return verifyFromRoot(root,params,true);
}

/** Parse synthetic mount metadata only. Cannot inspect or override the live mount. */
export function verifyTask200WifMountFixture(fdinfo,mountinfo){
  if(process.env.NODE_ENV!=="test")deny("FIXTURE_SCOPE");
  return requireDedicatedNoSwapMount(mountinfo,parseMountId(fdinfo),DELIVERY_ROOT);
}
