import { Router, type IRouter, type Request, type Response } from "express";
import { getCompanyIdForWrite, requireAuth } from "../middleware/auth";
import { hasRecentVerifiedGpt02DevGoogleOperator } from "../lib/gpt02-google-auth-gate.mjs";
import { createRequestDecisionWriter } from "../../../../scripts/dev/gpt02-reusable-preparer/operational/operational-flow.mjs";

const router: IRouter=Router();
// Separate source-only endpoint; existing preparation, approval and dispatch
// routes are untouched. Never enable until exact release gate has passed.
router.post("/ai-tasks/:id/gpt02-prepare-owner-decision",requireAuth,
 async(req:Request,res:Response):Promise<void>=>{
  res.setHeader("Cache-Control","no-store");
  if(process.env.NODE_ENV!=="development"||process.env.APP_ENV!=="development"||process.env.GPT02_PREPARE_OPERATIONAL_ENABLED!=="true"){res.sendStatus(404);return;}
  if(!hasRecentVerifiedGpt02DevGoogleOperator(req.user)||getCompanyIdForWrite(req)!=="default"){res.status(403).json({error:"FRESH_GOOGLE_OWNER_REQUIRED",dispatchPermitted:false});return;}
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<=139||req.body?.claims?.taskId!==id){res.status(400).json({error:"TASK_SCOPE",dispatchPermitted:false});return;}
  try{const decide=createRequestDecisionWriter(req,"default");res.status(200).json(await decide(req.body));}
  catch{res.status(409).json({error:"DECISION_DENIED_OR_UNKNOWN_NO_RETRY",dispatchPermitted:false});}
 });
export default router;
