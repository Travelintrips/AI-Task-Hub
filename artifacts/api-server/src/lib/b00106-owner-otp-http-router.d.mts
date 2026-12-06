import type {Router,RequestHandler} from 'express';
export function createB00106OwnerOtpHttpRouter(options:{
 requireAuth:RequestHandler;
 verifyOwner?: (args:{req:unknown;googleAccessToken:string})=>Promise<unknown>;
 loadTrustedReview?: (args:unknown)=>Promise<unknown>;
 withIssuer?: ()=>Promise<unknown>;
 deliverOwnerOtp?: (args:unknown)=>Promise<unknown>;
 serverReviewSecretBase64url?:string;
 secretBase64url?:string;
 env?:NodeJS.ProcessEnv;
 now?:()=>number;
}):Router;
