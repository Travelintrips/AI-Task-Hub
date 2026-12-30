// Exact excerpt from installed OpenClaw 2026.12.21 bash-tools bundle.
const x=parseAgentSessionKey(e?.sessionKey);const S=e?.agentId??(x?resolveAgentIdFromSessionKey(e?.sessionKey):void 0);const C=createExecRequestPreparation({defaults:e,agentId:S,resolveHostForParams:t=>resolveExecHost(t,e)});
