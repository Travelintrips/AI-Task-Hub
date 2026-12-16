// This module is loaded only after the standalone DEV service passes its own gate.
import "./lib/runtime-session-secret";
export { extractUser } from "./middleware/auth";
export { registerRecoveryPlan } from "./routes/auth";
