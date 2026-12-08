/**
 * Source-only dedicated CST-DEV Phase-0 cutover intent store.
 * Durable challenge/receipt before a future independently authorized cutover.
 * No legacy OTP tables, SQL, SMTP, HTTP registration or runtime changes.
 */
import {createHash,createHmac,randomUUID,timingSafeEqual} from "node:crypto";
import {constants} from "node:fs";
import {lstat,realpath,open} from "node:fs/promises";
import {resolve,join,isAbsolute} from "node:path";
import {CUTOVER_PURPOSE,CUTOVER_ACTION,CUTOVER_PROJECT,CUTOVER_SOURCE_SHA} from
  "./issue1947_phase0_cutover_intent.mjs";
const SHA=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_FILE=4096;
const h=(key,v)=>createHmac("sha256",key).update(v,"utf8").digest("hex");
const sha=v=>createHash("sha256").update(v,"utf8").digest("hex");
const same=(a,b)=>typeof a==="string"&&typeof b==="string"&&SHA.test(a)&&SHA.test(b)&&
  timingSafeEqual(Buffer.from(a,"hex"),Buffer.from(b,"hex"));
const deny=()=>{throw Error("CUTOVER_PRIVATE_STORE_UNAVAILABLE")};
const fields=["purpose","action","project","sourceSha","buildDigestSha256",
  "challengeId","ownerId","contextSha256","sessionSha256","emailHmac","otpHmac"];
const rowValid=(x,now)=>{
  if(!x||typeof x!=="object"||Array.isArray(x)||
    Object.keys(x).sort().join(",")!==[...fields,"expiresAtMs"].sort().join(",")||
    x.purpose!==CUTOVER_PURPOSE||x.action!==CUTOVER_ACTION||
    x.project!==CUTOVER_PROJECT||x.sourceSha!==CUTOVER_SOURCE_SHA||
    !UUID.test(x.challengeId??"")||!Number.isSafeInteger(x.ownerId)||x.ownerId<=0||
    ![x.buildDigestSha256,x.contextSha256,x.sessionSha256,x.emailHmac,x.otpHmac]
      .every(z=>typeof z==="string"&&SHA.test(z))||
    !Number.isSafeInteger(x.expiresAtMs)||x.expiresAtMs<=now||
    x.expiresAtMs>now+300_000)deny();
  return x;
};
const match=(full,check)=>fields.every(k=>full[k]===check[k]);
export async function createPhase0CutoverPrivateStore({
  directory,secretBase64url,receiptSecretBase64url,clock=()=>Date.now()
}={}) {
  if(typeof directory!=="string"||!isAbsolute(directory)||resolve(directory)!==directory||
    directory.length>1024||typeof secretBase64url!=="string"||
    !/^[A-Za-z0-9_-]{43}$/.test(secretBase64url)||
    typeof receiptSecretBase64url!=="string"||
    !/^[A-Za-z0-9_-]{43}$/.test(receiptSecretBase64url)||
    receiptSecretBase64url===secretBase64url||
    typeof clock!=="function")deny();
  const key=Buffer.from(secretBase64url,"base64url");
  const receiptKey=Buffer.from(receiptSecretBase64url,"base64url");
  if(key.length!==32||key.toString("base64url")!==secretBase64url||
    receiptKey.length!==32||
    receiptKey.toString("base64url")!==receiptSecretBase64url)deny();
  const safeFolder=async()=>{
    const st=await lstat(directory);
    if(!st.isDirectory()||st.isSymbolicLink()||await realpath(directory)!==directory)deny();
    if(process.platform!=="win32"&&
      ((st.mode&0o077)!==0 || st.uid!==process.getuid()))deny();
  };
  await safeFolder();
  const filename=(prefix,id)=>join(directory,prefix+"-"+id+".json");
  const folderSync=async()=>{
    if(process.platform==="win32")return;
    const f=await open(directory,constants.O_RDONLY|constants.O_NOFOLLOW);
    try{await f.sync()}finally{await f.close()}
  };
  const createExclusive=async(path,payload)=>{
    await safeFolder();
    if(Buffer.byteLength(payload,"utf8")>MAX_FILE)deny();
    const f=await open(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|
      (constants.O_NOFOLLOW??0),0o600);
    try{await f.writeFile(payload+"\n","utf8");await f.sync()}
    finally{await f.close()}
    await folderSync();
  };
  const read=async(path)=>{
    await safeFolder();
    const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    try {
      const st=await f.stat();
      if(!st.isFile()||st.size<2||st.size>MAX_FILE)deny();
      if(process.platform!=="win32"&&
        ((st.mode&0o077)!==0||st.uid!==process.getuid()))deny();
      return JSON.parse(await f.readFile({encoding:"utf8"}));
    }finally{await f.close()}
  };
  const exists=async(path)=>{
    try{const f=await lstat(path);return f.isFile()||f.isSymbolicLink()}
    catch(e){if(e?.code==="ENOENT")return false;deny()}
  };
  const getChallenge=async(id)=>{
    if(typeof id!=="string"||!UUID.test(id))deny();
    const doc=await read(filename("challenge",id));
    if(!doc||Object.keys(doc).sort().join(",")!=="mac,row"||
       typeof doc.mac!=="string"||
       !same(doc.mac,h(key,"CUTOVER_CHALLENGE_V1:"+JSON.stringify(doc.row))))deny();
    const row=rowValid(doc.row,clock());
    if(row.challengeId!==id)deny();
    return row;
  };
  // The storage-only key signs private on-disk files; the DISTINCT
  // consent-intent key signs the receipt consumed by Owner HTTP core.
  // Never reuse the audit key as an external Owner consent MAC.
  const receiptMac=(row,x)=>h(receiptKey,JSON.stringify([
    "CST_DEV_PHASE0_CUTOVER_RECEIPT_V1",row.challengeId,row.ownerId,
    row.purpose,row.sourceSha,row.buildDigestSha256,row.contextSha256,
    row.sessionSha256,row.emailHmac,x.receiptId,x.receiptSha256
  ]));
  const receiptRow=(row,receipt)=>({
    row,receipt,mac:h(key,"CUTOVER_RECEIPT_FILE_V1:"+JSON.stringify([row,receipt]))
  });
  return Object.freeze({
    issue:async(row)=>{
      try{
        rowValid(row,clock());
        await createExclusive(filename("challenge",row.challengeId),JSON.stringify({
          row,mac:h(key,"CUTOVER_CHALLENGE_V1:"+JSON.stringify(row))
        }));
        return {stored:true};
      }catch{return {stored:false}}
    },
    markSent:async(id)=>{
      try{
        const row=await getChallenge(id);
        if(await exists(filename("invalid",id)))return false;
        await createExclusive(filename("sent",id),JSON.stringify({
          challengeId:id,mac:h(key,"CUTOVER_SENT_V1:"+JSON.stringify(row))
        }));
        return true;
      }catch{return false}
    },
    invalidate:async(id)=>{
      if(!UUID.test(id??""))return;
      try{
        await createExclusive(filename("invalid",id),JSON.stringify({
          challengeId:id,mac:h(key,"CUTOVER_INVALID_V1:"+id)
        }));
      }catch{}
    },
    consumeOnce:async(check)=>{
      try {
        const id=check?.challengeId;
        if(typeof id!=="string"||!UUID.test(id))deny();
        // The first OTP attempt burns this challenge, including wrong codes.
        await createExclusive(filename("claim",id),JSON.stringify({
          challengeId:id,mac:h(key,"CUTOVER_CLAIM_V1:"+id)
        }));
        const row=await getChallenge(id);
        if(await exists(filename("invalid",id)))deny();
        const sent=await read(filename("sent",id));
        if(sent?.challengeId!==id ||
           !same(sent?.mac,h(key,"CUTOVER_SENT_V1:"+JSON.stringify(row))))deny();
        if(!match(row,check))return {code:"OTP_INVALID"};
        const receiptId=randomUUID();
        const receiptSha256=sha(JSON.stringify([
          row.challengeId,row.purpose,row.sourceSha,row.ownerId,row.contextSha256
        ]));
        const confirmedAtMs=clock();
        if(!Number.isSafeInteger(confirmedAtMs))deny();
        const receipt={code:"RECORDED",receiptId,receiptSha256,
          confirmedAtMs,validUntilMs:confirmedAtMs+900_000};
        receipt.receiptMacSha256=receiptMac(row,receipt);
        await createExclusive(filename("receipt",id),JSON.stringify(receiptRow(row,receipt)));
        return receipt;
      }catch{return {code:"OTP_INVALID"}}
    },
    receiptReadback:async(check)=>{
      try{
        const id=check?.challengeId;
        if(typeof id!=="string"||!UUID.test(id))deny();
        const doc=await read(filename("receipt",id));
        if(!doc || !doc.row || !doc.receipt ||
          !same(doc.mac,h(key,"CUTOVER_RECEIPT_FILE_V1:"+
            JSON.stringify([doc.row,doc.receipt]))))deny();
        if(!match(doc.row,check)||doc.row.challengeId!==id||
           doc.receipt.code!=="RECORDED"||!UUID.test(doc.receipt.receiptId??"")||
           !SHA.test(doc.receipt.receiptSha256??"")||
           !Number.isSafeInteger(doc.receipt.confirmedAtMs)||
           !Number.isSafeInteger(doc.receipt.validUntilMs)||
           doc.receipt.confirmedAtMs>clock()+30_000||
           doc.receipt.validUntilMs-doc.receipt.confirmedAtMs!==900_000||
           clock()>=doc.receipt.validUntilMs||
           !same(doc.receipt.receiptMacSha256,receiptMac(doc.row,doc.receipt)))deny();
        return doc.receipt;
      }catch{return {code:"CONTEXT_MISMATCH"}}
    }
  });
}
