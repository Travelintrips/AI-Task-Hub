import type {Router,RequestHandler,Request} from 'express';
export function createB00106OwnerOtpHttpRouter(options:{
 requireAuth:RequestHandler;
 verifyOwner?: (args:{req:Request;googleAccessToken:string})=>Promise<unknown>;
 reserveHttpAttemptOnce?: (args:{phase:'issue'|'confirm';sessionToken:string;
   ownerId:string;nowMs:number})=>Promise<boolean>;
 loadTrustedReview?: (args:unknown)=>Promise<unknown>;
 withIssuer?: ()=>Promise<unknown>;
 withApprovalReader?: ()=>Promise<unknown>;
 withApprovalWriter?: ()=>Promise<unknown>;
 deliverOwnerOtp?: (args:unknown)=>Promise<unknown>;
 // This port is absent by default; only explicit CST-DEV stage credentials
 // can bind it. The active runtime remains disabled.
 recordConfirmedConsentOnce?: (consent:unknown)=>Promise<unknown>;
 // Read-only consent writer+reader login/TLS/RLS preflight before OTP use.
 preflightConfirmedConsent?: ()=>Promise<unknown>;
 serverReviewSecretBase64url?:string;
 secretBase64url?:string;
 env?:NodeJS.ProcessEnv;
 now?:()=>number;
}):Router;
