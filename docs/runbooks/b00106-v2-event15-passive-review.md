# CST-DEV B001-06 — prospective event 15 passive inspection

**Draft source only. No authorization and no production deployment.**

This addition is a structural readback of a *hypothetical* first fourth `JOB_CLAIMED` event after 12 immutable historical events, then distinct v2 custodian event 13 and explicit Owner event 14. It cannot emit events and cannot approve claims. It extends neither the active producer nor the v2 database reader. The existing 12/13/14 production reader must continue to reject event 15.

## Guarded properties

- Exact 15-event history, with first 14 checked by the reviewed v2 structural helper.
- A fourth claim must have a distinct event UUID, one new `claimed:<uuid>` fence and exact custodian, Owner, third claim and frozen evidence references.
- Claimed time must follow the new two-party receipts and remain within the strict 120-second budget. Never extend, backdate or replay an expired signature.
- Duplicate, extra, third-fence replay, forged lineage and existing result/ACK are rejected.
- Even the positive synthetic 15-event case returns `NO_GO_V2_FIFTEENTH_EVENT_NOT_AUTHENTICATED`, without DB/OS authentication, claim, lease, worker, result or ACK grants.

## Still required before any live authorization

Independent signed custody and Owner authentication, exact TLS/RLS database principal, root-controlled one-shot intent and compare-and-swap, fenced producer POST, 15-event root/DB release and reader upgrades, separate generation and Windows witness, native provenance, receiver and ACK proofs, and independent security review with disposable PostgreSQL/HTTP/Windows tests. An expired old Owner session is never renewed automatically. PROD remains untouched.
