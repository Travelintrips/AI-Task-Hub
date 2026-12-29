import type {Request,RequestHandler} from 'express';
export function createB00106RecoveryOtpHandlers(options:{
 env?:NodeJS.ProcessEnv;
 getPorts:()=>unknown;
 verifyOwner:(args:{req:Request;googleAccessToken:string})=>Promise<unknown>;
 now?:()=>number;
}):Readonly<{status:RequestHandler;issue:RequestHandler;confirm:RequestHandler}>;

export const createB00106SuccessorOtpHandlers:typeof createB00106RecoveryOtpHandlers;
