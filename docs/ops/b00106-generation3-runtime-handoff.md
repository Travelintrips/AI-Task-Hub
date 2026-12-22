# CST-DEV generation 3 runtime follow-up (DRAFT / HOLD)

PR 555 merged as d337bccde1b5990d59542b617da592d993481a50. Required exact merge CI 51083997719 succeeded (attempt 2 retried only the interrupted PostgreSQL job). The reviewed schema-only migration committed on CST-DEV cluster 7637214177080662943; separate read-only postconditions passed 10/10 including parent/R11 history, original ledger, FORCE RLS and absent G3. Schema-only backup verified by SHA-256 and pg_restore TOC, not a full restore exercise.

The independently authenticated root administrative runner returned its actual disposition projection at 2026-12-22T14:55:13.092Z:
- R11 FAILED, three events, zero sessions, consumed prior consent exactly once.
- Disposition event 00ee14a0-2cf8-46fa-bc70-41765e5e1708, payload digest dee83a2f568a9c8bec86fcaa7195afb9843fb38ba1d45b12836653256d88fd83.
- New generation dd5bcc43-1613-4a6d-96af-26b0cd7c6f92: no ledger row, collision, reservation event or session.
- Parent BLOCKED; B001-06 and B001-07 PENDING. No claim, execution, result, ACK or reservation granted.
- Legacy switches and global worker/dispatcher remain OFF; PROD image and start time unchanged.

This documentation is a checkpoint, not runtime authority. It does not substitute for a fresh root-protected observation, exact code review, or new one-use Owner consent. This PR is a draft and must not be deployed/merged until the live writer, lifecycle and independent receiver ports are integrated and approved. No replay of R11 or old consent.

## Follow-up operational and receiver source checkpoint

SOP_READ: ChatGPT; job master483 JOB-05/B001-06; CST-DEV source-only draft; Core-AI-Foundation SOP 1.2.0 at 19eba0f8fcfa042a14c1106becb1fcc557b1151a; AI Task AGENTS.md blob 1d0ea5cd10566adc0b0ca2167edae01543b80ef2; base d337bccde1b5990d59542b617da592d993481a50; prior draft 0513de514dcf5981159bc5ec1c3ca8c1d073e2ee. AGENTS references docs/ai-kernel-v2.md, not present in either repo at checked refs or local history; no new architecture or schema is assumed. Retain reviewed B001-06 scopes and prior HOLD. No runtime deployment or new database operation authorized by this source checkpoint.

Prior draft exact HEAD 0513de51 both mandatory CI jobs successful. Added distinct root IPC read-only operational checkpoint: consumed ledger plus exact immutable reservation, reviewed source, stable R11 custody, five-second DB observation, no grants. API independently checks socket ancestry/owner, fresh review, and private WeakSet authentication. Source-only G3 lifecycle factory uses the exact fixed DEV writer, parent/child/archive locks, current independent checkpoint after lock, revalidates ledger and consent window before commit. Dedicated root receiver obtains protected native phase bundles and receipt, pinned dedicated observer registry, and cross-matches native/QA bytes and the consumed G3 ledger, with separate terminal proof. API admits receiver by authenticated socket only; producer and receiver have distinct service auth on separate G3 routes. Default OFF; no legacy fallback, implicit authority, generic worker, or new reservation entrypoint. Actual deployment, root service release installation, G3 reservation/consent preparation and atomic consumption, coordinator/native capture wiring and deployment planner remain incomplete. No consent requested. Eight new focused test cases passed (operational checkpoint 3, runtime boundary/receiver 3, route guard 2); first runtime test exposed circular module initialization, repaired by lazy identity validation. Mandatory exact candidate CI will retest affected integration. No active DB changes.

### G3 reservation proposal and module dependency correction

The first runtime integration CI reported a failing legacy refresh-import step. A local reproduction exposed an ESM cycle (`generation3Identity` before initialization); identity is now isolated in a pure module and the exact refresh module import succeeds. New/affected checkpoint, boundary, runtime and manifest tests: 10/10; affected atomic and receiver candidate tests: 5/5. Manifest proposal now binds immutable R11 disposition and exact archive/parent/config facts. This is still candidate-only: no mounted reservation writer, consent, deployment, claim, execution or ACK.
