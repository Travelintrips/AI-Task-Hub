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
 // This port is intentionally absent from the live runtime composer.
 // B00106_CONFIRMED_CONSENT_STAGE_ENABLED remains default OFF.
 recordConfirmedConsentOnce?: (consent:unknown)=>Promise<unknown>;
 serverReviewSecretBase64url?:string;
 secretBase64url?:string;
 env?:NodeJS.ProcessEnv;
 now?:()=>number;
}):Router;
