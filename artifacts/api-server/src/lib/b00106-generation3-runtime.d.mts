import type {RequestHandler} from 'express';
export function createGeneration3BridgeHandler(action:'reserve'|'preflight'|'claim-initial'|'failure'|'claim-remedial'|'plan'|'result'|'complete'|'final-readback'|'continue-native-noeffect'|'continuation-readback'):RequestHandler;
