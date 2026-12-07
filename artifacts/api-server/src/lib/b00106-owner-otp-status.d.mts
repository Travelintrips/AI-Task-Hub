import type {RequestHandler} from 'express';
import type {B00106OwnerRuntimePorts} from './b00106-owner-runtime-ports.mjs';

export function createB00106OwnerOtpStatusHandler(options:{
 env?:NodeJS.ProcessEnv;
 getPorts:()=>Readonly<B00106OwnerRuntimePorts>;
 now?:()=>number;
}):RequestHandler;
