export interface B00106OwnerRuntimePorts {
 serverReviewSecretBase64url?:string;
 secretBase64url?:string;
 withIssuer?:()=>Promise<unknown>;
 withApprovalReader?:()=>Promise<unknown>;
 withApprovalWriter?:()=>Promise<unknown>;
 reserveHttpAttemptOnce?:(args:{phase:'issue'|'confirm';ownerId:string;
   sessionToken:string;nowMs:number})=>Promise<boolean>;
 loadTrustedReview?:(args:{owner:unknown;phase:'issue'|'confirm'})=>Promise<unknown>;
 deliverOwnerOtp?:(args:{owner:unknown})=>Promise<unknown>;
 // Absent unless separate explicit CST-DEV consent stage and credentials.
 recordConfirmedConsentOnce?:(consent:unknown)=>Promise<unknown>;
 readExistingConfirmedConsent?:(args:{ownerId:string;googleSubjectId:string})=>Promise<unknown>;
 preflightConfirmedConsent?:()=>Promise<unknown>;
}
export function createB00106OwnerRuntimePorts(options?:{
 env?:NodeJS.ProcessEnv;
}):Readonly<B00106OwnerRuntimePorts>;
