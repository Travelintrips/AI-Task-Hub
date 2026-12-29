import { Router, type IRouter, type Request, type Response } from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getCompanyIdForWrite, requireAuth } from "../middleware/auth";
import { hasRecentVerifiedGpt02DevGoogleOperator } from "../lib/gpt02-google-auth-gate.mjs";
import { logger } from "../lib/logger";
import { readPreparationFacts } from "./gpt02-preparation";
import { createRequestDecisionWriter } from "../../../../scripts/dev/gpt02-reusable-preparer/operational/operational-flow.mjs";
import { ownerSign, issuerSign, issueGrant } from "../../../../scripts/dev/gpt02-reusable-preparer/operational/rpc-client.mjs";
import { canonicalPrepareOnlyClaims } from "../../../../scripts/dev/gpt02-reusable-preparer/contract.mjs";
const router: IRouter=Router();
const hash=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
const exact=(value:unknown,keys:string[])=>!!value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const deny=(res:Response,status:number,error:string)=>res.status(status).json({
 error,decisionRecorded:false,ownerSignatureVerified:false,issuerSignatureVerified:false,
 grantIssued:false,prepared:false,dispatchPermitted:false,finalAckVerified:false,retryPermitted:false,
});
router.post("/ai-tasks/200/gpt02-prepare-owner-decision",requireAuth,
 async(req:Request,res:Response):Promise<void>=>{
  res.setHeader("Cache-Control","no-store");
  if(process.env.NODE_ENV!=="development"||process.env.APP_ENV!=="development"||process.env.GPT02_PREPARE_OPERATIONAL_ENABLED!=="true"){res.sendStatus(404);return;}
  const now=Date.now();
  if(!hasRecentVerifiedGpt02DevGoogleOperator(req.user,process.env,now)||getCompanyIdForWrite(req)!=="default"){deny(res,403,"FRESH_GOOGLE_SUPER_ADMIN_REQUIRED");return;}
  if(!exact(req.body,["confirmedFactsSha256"])||typeof req.body.confirmedFactsSha256!=="string"||!/^[a-f0-9]{64}$/.test(req.body.confirmedFactsSha256)){deny(res,400,"EXACT_FACTS_CONFIRMATION_REQUIRED");return;}
  if(req.get("origin")!=="https://dev-ai-task.cstlogistic.co.id"||req.get("host")!=="dev-ai-task.cstlogistic.co.id"){deny(res,403,"SAME_ORIGIN_REQUIRED");return;}
  let decisionRecorded=false,decisionId:string|undefined,ownerVerified=false,issuerVerified=false;
  try{
   const facts=await readPreparationFacts(200,"default",req.user?{id:req.user.id,email:req.user.email,role:req.user.role}:null);
   if(!facts?.persisted||facts.preparation.eligible!==true){deny(res,409,"TASK200_PERSISTED_FACTS_NOT_ELIGIBLE");return;}
   const p=facts.persisted,instruction=p.task.description??"",instructionSha256=hash(instruction);
   const canonicalFacts={task:p.task,member:p.member,audit:p.audit,existingExecutionCount:p.existingExecutionCount,instructionSha256};
   if(hash(JSON.stringify(canonicalFacts))!==req.body.confirmedFactsSha256){deny(res,409,"TASK200_FACTS_CHANGED_REFRESH_PREVIEW");return;}
   if(!p.member||p.member.isActive!==true||p.task.assignedToId!==p.member.id||
      p.audit?.memberId!==p.member.id||p.audit?.taskId!==200||p.audit?.companyId!=="default"||
      p.audit?.actorIdentity?.id!==String(req.user!.id)||p.audit?.actorIdentity?.role!=="super_admin"||
      p.audit?.userEmail?.trim().toLowerCase()!==req.user!.email.trim().toLowerCase()||
      p.audit?.operatorApprovalGranted!==false||p.audit?.commandDispatched!==false||p.existingExecutionCount!==0){
    deny(res,409,"TASK200_PIC_AUDIT_OR_EXECUTION_SCOPE_MISMATCH");return;
   }
   const issuedAtMs=Date.now(),expiresAtMs=issuedAtMs+120000;
   const claims={v:1,environment:"DEV",project:"xssrfshdrtdfupgqwfdw",purpose:"prepare-only",
    companyId:"default",taskId:200,picId:p.member.id,picAuditId:p.audit.id,instructionSha256,
    ownerSubject:String(req.user!.id),requestId:randomUUID(),grantId:randomUUID(),
    nonceDigest:hash(randomBytes(32)),issuedAtMs,expiresAtMs} as const;
   const canonical=canonicalPrepareOnlyClaims(claims),claimsSha256=hash(canonical);
   const decision=await createRequestDecisionWriter(req,"default")({
    action:"APPROVE_PREPARE_ONLY",claims,confirmedClaimsSha256:claimsSha256,
   });
   if(decision?.decisionRecorded!==true||decision?.claimsSha256!==claimsSha256||typeof decision?.decisionId!=="string"){
    deny(res,409,"OWNER_DECISION_RECEIPT_INVALID");return;
   }
   decisionRecorded=true;decisionId=decision.decisionId;
   const ownerEnvelope=await ownerSign(claims);
   if(!exact(ownerEnvelope,["claims","ownerSignature"])||canonicalPrepareOnlyClaims(ownerEnvelope.claims)!==canonical||typeof ownerEnvelope.ownerSignature!=="string"){
    res.status(409).json({error:"OWNER_SIGNER_RECEIPT_INVALID",decisionRecorded,decisionId,ownerSignatureVerified:false,issuerSignatureVerified:false,grantIssued:false,prepared:false,dispatchPermitted:false,finalAckVerified:false,retryPermitted:false});return;
   }
   ownerVerified=true;
   const signedEnvelope=await issuerSign(ownerEnvelope);
   if(!exact(signedEnvelope,["claims","ownerSignature","issuerSignature"])||canonicalPrepareOnlyClaims(signedEnvelope.claims)!==canonical||signedEnvelope.ownerSignature!==ownerEnvelope.ownerSignature||typeof signedEnvelope.issuerSignature!=="string"){
    res.status(409).json({error:"ISSUER_SIGNER_RECEIPT_INVALID",decisionRecorded,decisionId,ownerSignatureVerified:ownerVerified,issuerSignatureVerified:false,grantIssued:false,prepared:false,dispatchPermitted:false,finalAckVerified:false,retryPermitted:false});return;
   }
   issuerVerified=true;
   const grant=await issueGrant(signedEnvelope);
   if(grant?.grantIssued!==true||grant?.grantId!==claims.grantId||grant?.claimsSha256!==claimsSha256||grant?.prepared!==false||grant?.dispatchPermitted!==false||grant?.finalAckVerified!==false){
    res.status(409).json({error:"GRANT_ISSUER_RECEIPT_INVALID",decisionRecorded,decisionId,ownerSignatureVerified:ownerVerified,issuerSignatureVerified:issuerVerified,grantIssued:false,prepared:false,dispatchPermitted:false,finalAckVerified:false,retryPermitted:false});return;
   }
   res.status(200).json({taskId:200,decisionId,claimsSha256,grantId:grant.grantId,
    decisionRecorded:true,ownerSignatureVerified:true,issuerSignatureVerified:true,grantIssued:true,
    prepared:false,dispatchPermitted:false,commandDispatched:false,finalAckVerified:false,retryPermitted:false});
  }catch{
   logger.warn({taskId:200,decisionRecorded,decisionId,code:"TASK200_OWNER_GRANT_ORCHESTRATION_INCOMPLETE"},"Task200 owner/grant chain failed closed; no retry");
   res.status(409).json({error:decisionRecorded?"DECISION_RECORDED_SIGNER_CHAIN_INCOMPLETE_NO_RETRY":"TASK200_OWNER_GRANT_CHAIN_DENIED_NO_RETRY",
    decisionRecorded,decisionId,ownerSignatureVerified:ownerVerified,issuerSignatureVerified:issuerVerified,
    grantIssued:false,prepared:false,dispatchPermitted:false,finalAckVerified:false,retryPermitted:false});
  }
 });
export default router;
