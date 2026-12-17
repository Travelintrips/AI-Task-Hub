# B001-06 — bind recipient OTP to existing Google Super Admin preflight

The existing DEV API route `POST /auth/gpt02/operator-identity-preflight` already uses `requireAuth`, live `supabase.auth.getUser(accessToken)`, Google OAuth evidence and a unique current active Super Admin record from its database. It now calls `bindB00106OwnerMailRecipient` after those checks to verify a single canonical SMTP destination derived from that **database record**, matching the signed app user and live Supabase identity.

The new helper is **pure/read-only**. It returns a server-side candidate `verifiedOwnerEmail`, but this function alone **cannot** authenticate its input objects and does **not** authorize an email, issue or reserve a B001-06 OTP, grant consent, authenticate an OpenClaw reviewer, or write to PostgreSQL. The HTTP response reports only `ownerEmailMatchedToCurrentDbProfile:true` and `smtpSendingEnabled:false`, without returning the address or a ticket.

This checkpoint makes it possible for a future *trusted host-only* OTP issuance handler to receive an email destination from authenticated provider and database evidence rather than a client-provided field. Before actual DEV email sending, the caller must still bind (1) authenticated server-owned review source and secret, (2) durable rate/issue reservation and restricted DB attempt ledger, (3) reviewed Hostinger SMTP credentials, and (4) real Owner approval event and independent readback. The separate Engineering Owner OTP review service has a different purpose and its receipts must not be substituted.

**Status: source-only, NO_GO.** No new login method, browser email input, SMTP dispatch, claim, lease, worker, ACK, database DDL, or PROD change.
