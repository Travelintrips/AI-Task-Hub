import type {Request,RequestHandler} from 'express';
export const B00106_IDENTITY_ONLY_PURPOSE:string;
export function createB00106OwnerIdentityOnlyOtpHandlers(options:{
 env?:NodeJS.ProcessEnv;
 getPorts:()=>unknown;
 verifyOwner:(input:{req:Request;googleAccessToken:string})=>Promise<unknown>;
 now?:()=>number;
}):Readonly<{status:RequestHandler;issue:RequestHandler;confirm:RequestHandler}>;
