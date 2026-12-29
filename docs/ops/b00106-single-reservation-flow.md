# B001-06 CST-DEV single reservation flow

Source-only refactor against PR480 merge dcf0541e476e43ff2a1f39e819fff3789f68dce4.
CST Global Development SOP 1.1.0, Core-AI-Foundation develop
296a332abe86e60e3e88c3d014c3909a4bfcb257. Critical: independent exact-head human
review and DEV CI are required before integration. AGENTS references an
ai-kernel-v2 document not present in this checkout; no schema, connector,
role, architecture, admission or live policy change is proposed.

One orchestration path uses the existing authenticated observer, consent
reader, atomic writer and independent readback. Each checkpoint is authorized
once in the orchestration; the atomic writer still revalidates its authenticated
consent and DB fences. Reader and writer are closed before the next phase,
rather than held while waiting for independent observation. An existing
reservation or read-only absence opens no writer. Uncertain commit is
reconciled once, never blindly retried. Ambiguous observations fail closed.
No authority is created by the orchestration helper or its tests.

Local isolated Node v22.23.3 synthetic unit and focused regression: 50/50 PASS
(test/development, clean environment). New tests are included in existing
DEV Verify. Node24 CI and independent review pending. No live DB, service,
deployment, OTP, worker, receiver or PROD operation. Older OTP is not
retargeted and PR480 transition is not authorized by this refactor.
