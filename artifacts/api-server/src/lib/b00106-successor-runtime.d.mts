import type { RequestHandler } from 'express';
export function createB00106SuccessorBridgeHandler(action:'reserve'|'preflight'|'claim-initial'|'failure'|'claim-remedial'|'plan'|'result'|'complete'|'final-readback'):RequestHandler;
