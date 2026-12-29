import type {Request,RequestHandler} from "express";
export interface Issue1947VerifiedHubOwner {
  user:unknown;
  sessionToken:string;
  verifiedGoogleOwner:true;
  verifiedOwnerEmail:string;
  googleIdentityProof:{
    verifiedGoogleOwner:true;
    googleSubjectId:string;
    googleVerifiedAtMs:number;
  };
}
export function createIssue1947Phase0PreconsentHandlers(args:{
  env?:NodeJS.ProcessEnv;
  verifyOwner:(args:{req:Request;googleAccessToken:string})=>
    Promise<Issue1947VerifiedHubOwner|null>;
  getPorts:()=>Promise<unknown>;
  now?:()=>number;
}):{
  status:RequestHandler;
  issue:RequestHandler;
  confirm:RequestHandler;
};
