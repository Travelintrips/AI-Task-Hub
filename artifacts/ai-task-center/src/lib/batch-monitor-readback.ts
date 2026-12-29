// Presentation only. A failed/refetch-error response can retain query data.
// The UI must not present that cache as a successful readback or mount actions from it.
// This is not authentication, evidence validation or operational authorization.
export function canRenderBatchMonitorReadback(state: {isSuccess:boolean;isError:boolean;data:unknown}): boolean {
 return state.isSuccess===true&&state.isError===false&&state.data!==null&&state.data!==undefined;
}
