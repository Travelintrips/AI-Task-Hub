# B001-06 — read-only review custody for the non-root DEV service

**CST-DEV, source-only proposal. No live changes, no Owner authorization or release.**

The running `ai-task-development` image uses Linux UID/GID `1000:1000` (`node`). A root-only directory `0700` and file `0600` are not readable by that service. The review loader previously required exactly those modes, making a correctly protected root-issued review inaccessible.

The revised loader still demands a **fixed path**, root ownership and independently validated advisory HMAC/source commit. For a non-root service it accepts exactly **root:service-effective-GID** on the immediate review directory with mode `0750`, and the review manifest with mode `0640`. Group has **read/traverse only**, no write. It rejects world-readable/writable files, group write, service-owned files, incorrect group, special permission bits, symbolic links, extra hard links and invalid/expired reviews. Runtime parents `/etc` and `/etc/ai-task` must be root-owned directories without group/world write permissions. A process actually running as root may still use the original root-only `0700/0600` pattern. Test runner-owned `0700/0600` paths are accepted only with `NODE_ENV=test` and an explicit alternate path; production continues to reject alternate paths.

**When separately authorized to provision CST-DEV**, a trusted root host process—not the application—must create the file with numeric UID:GID `0:1000`, `0750` for `/etc/ai-task/b00106-owner-otp` and `0640` for `review.json`, under a protected root-owned `/etc/ai-task`. The exact group must equal the runtime process's effective GID, not merely an arbitrary local group label. Never grant group write or place the HMAC signing secret in the review JSON. A textual OpenClaw verdict, including `PASS_SCOPED_SOURCE_ONLY`, is not by itself the authenticated host review receipt required by the loader.

**Local proof:** 8/8 focused Node tests PASS in isolated DELL worktree. A temporary Linux root-controlled fixture was read successfully by an actual separate unprivileged `nobody` process with matching root-owned read-only group; file/dir group write, wrong group, service-owned file and symlink cases were refused. The fixture was created under `/tmp` and removed. This does **not** certify a mounted live file, real Owner login/OTP, authenticated reviewer host process, SMTP delivery, claim, worker, ACK or PROD. Feature flags remain OFF and the release decision remains `NO_GO`.

## DEV-only Docker Compose bind mount — separate from GPT02 public trust

Read-only inspection of the VPS revealed the host directory
`/etc/ai-task/b00106-owner-otp` exists as `root:1000` mode `0750`,
but `review.json` is absent and the live `ai-task-development` container
does not mount `/etc/ai-task`. Existing GPT02 trust mounts are separate.

The candidate now includes
`deploy/hostinger/docker-compose.development.b00106-review.yml`,
which binds ONLY `/etc/ai-task/b00106-owner-otp` to the same container path
with `read_only: true`. This is a distinct override: the GPT02 public
trust overlay MUST stay unchanged.

`deploy/hostinger/compose.development.env.example` defaults
`B00106_OWNER_REVIEW_MOUNT_ENABLED=false`. Only a future
`deploy.sh development` call with the flag explicitly set to `true`
can include the extra file; the script checks the fixed host directory,
root-owned `/etc/ai-task`, exact host directory UID:GID:mode
`0:1000:750`, root-owned review UID:GID:mode:nlink `0:1000:640:1`,
and no symlinks, **before** any Docker build or container recreation.
If a prerequisite is missing, it exits with a nonzero code.

For current CST-DEV the review file remains missing, so mounting must
remain **disabled**. Do not create a placeholder signed manifest or
toggle feature flags to circumvent this gate. Merely mounting the file
would not establish authentic OpenClaw host review, Google Owner OTP,
SMTP, database TLS credentials or release authority. PROD remains
untouched. Run `node --test scripts/dev/b00106-owner-review-mount-contract.test.mjs`
to reproduce the static opt-in, read-only and GPT02 separation tests.

## Persisting existing B001-06 DEV staging across manual Hostinger dispatch

A 7 Dec 2026 `workflow_dispatch` DEV deploy re-created the app from exact
`develop`, overwriting a one-off local Compose override. The app remained
healthy, but B00106 scoped SMTP/database/HMAC environment variables were no
longer attached. `HOSTINGER_AUTO_DEPLOY=false` does not block **manual**
`workflow_dispatch`, and does not preserve additional untracked overlays.

`deploy/hostinger/deploy.sh development` now supports explicit, DEV-only
`B00106_OWNER_RUNTIME_STAGING_ENABLED=true` in the existing root-controlled
`/etc/ai-task/compose.development.env`. It loads the **already-existing**
`/etc/ai-task/b00106-owner-otp/compose-otp-disabled-stage.yml`; no credentials,
new keys, alternate email sender accounts or review receipts are generated.
The opt-in defaults OFF. It rejects simultaneous
`B00106_OWNER_REVIEW_MOUNT_ENABLED=true`, since the staging overlay already
includes the read-only review directory mount.

Before any image build, a dedicated preflight checks exact root ownership,
file modes, the 27 required environment fields, distinct keys/DB passwords,
SMTP sender restrictions, source SHA-256 and CA pin, read-only mount, and **all
four B00106 OTP/consent/claim flags OFF**. It prints no secret values and
blocks deployment rather than accepting partial configuration. The source-only
negative tests run in DEV CI. This staging is **not** Owner approval, an
authenticated OpenClaw host review receipt, claim/worker/ACK permission or PROD
authorization. Do not enable OTP unless an authentic short-lived host HMAC,
Google Owner proof and scoped PostgreSQL/SMTP are separately validated.

## DEV single-Owner OTP browser flow (Google step-up; still NO-GO)

The existing API now exposes `GET /api/auth/gpt02/b00106-owner-otp/status`,
requiring the **existing signed application JWT** for the unique Google-backed
Super Admin, and returning only whether the existing HTTP issue/confirm ports
are configured. This read-only request never calls Google/SMTP/PG or emits an
OTP. With either default-off B00106 gate, it returns `configured:false`.

The canonical AI Task SPA route `/gpt02/b00106-owner-otp` reuses the current
`/api/auth/google/start` callback. Only an explicit Owner click creates a
short-lived **non-secret timestamp intent** in `sessionStorage`. After fresh
Supabase Google authentication, the callback consumes that intent once and
binds the **access token only in transient JS module memory** for at most
5 minutes; it never places the provider token, OTP ticket, or code in local
storage, history state, URLs, logs, or React props. Refresh/close/logout clears
it. The Owner clicks separately to send an email and to confirm an eight-digit
code. A confirmed OTP is one-shot; a failed or uncertain result is never
automatically retried.

The client uses exactly the existing `POST /operator-identity-preflight`
for fresh Google `getUser` plus signed app JWT and unique active DB Owner,
then the existing `POST /b00106-owner-otp/issue` and `/confirm` with
session-bound CSRF and explicit fixed B00106 intent. The API uses the existing
Hostinger SMTP credentials, dedicated role/TLS/RLS clients, source-only
review HMAC and independent DB readback. All replies reject unexpected
Owner approval or claim/ACK grants.

**Operational limitations:** The new UI and status endpoint do not enable the
OTP: `B00106_OWNER_OTP_ISSUE_ENABLED` and
`B00106_OWNER_OTP_HTTP_BINDING_ENABLED` remain OFF by default; consent/claim
remain OFF. Real issuance additionally requires the existing trusted
90-second source-only review manifest to be available for *both* issue and
confirm; an expired/missing manifest fails closed. A UI code-confirmation
receipt is not permission for event13, a worker, a lease or PROD release.
No additional user, Google account, PostgreSQL role, SMTP mailbox or HMAC
secret is created.

### Review fixes: explicit consent separation and contract-first transport

The SOURCE_ONLY OTP screen's read-only status now reports `configured=false`
whenever `B00106_CONFIRMED_CONSENT_STAGE_ENABLED` is anything other than
exactly `false`, even if the separate consent writer and reader ports are
available. A verified OTP on this page cannot silently become a durable Owner
approval. Review tests cover `true` and unknown consent flag values.

All four existing B001-06 HTTP requests (Google Owner preflight, status, issue,
confirm) are defined in `lib/api-spec/openapi.yaml`. The application calls
the checked-in Orval-generated client functions and the existing auth-token
mutator. The request/response validation at the UI boundary remains stricter
than the generated types: it rejects any unexpected release, approval,
claim/ACK or consent evidence. Tokens and OTP tickets remain transient and
operations are not automatically retried.

The source-SHA-pinned existing `b00106-owner-otp-http-router.mjs` remains
byte-for-byte unchanged, including SHA-256
`52704cec6d658f827c00793805bd12d60e06060cc14804d3ae607c04c7a5b76c`.

### Live review is required before OTP appears ready

A complete server port configuration alone cannot make the new OTP page ready.
The read-only Super Admin status handler now loads the fixed root-owned review
manifest with the existing nonroot-safe loader and independently verifies the
server HMAC, exact pinned OTP source SHA-256, `SOURCE_ONLY` verdict and
**90-second issued receipt** with at least **30 seconds** still remaining.
Missing, expired, shortened, tampered, incorrectly scoped or mismatched proof
returns `configured:false`, without sending mail, contacting Google,
changing rate-limit counters or writing database rows. The UI distinguishes
this state from a confirmed release. Consent `true` or any unrecognized value
still blocks the source-only page.

This additional gate **does not** activate OTP or extend a review lease.
A real email test still needs independently authenticated Owner Google
step-up, a time-bound new source-review manifest covering *both* issue and
confirm, and a separately admitted CST-DEV-only OTP activation. The existing
HMAC issuer emits a 90-second receipt and `review.json` is currently absent;
never weaken receipt expiry or promote advisory proof to claim/worker/release.

The browser now repeats the read-only HMAC readiness check immediately
before either `issue` or `confirm`; if review expires after initial
page load, it clears the transient Google proof and blocks the OTP operation
**before consuming** an HTTP rate-limit reservation or OTP attempt. This is
a fail-closed safety enhancement, not a mechanism to extend the 90-second
receipt, perform an automatic retry or grant release.

### Global Owner canonical Google profile binding — no DB mutations

CST-DEV actual `public.users` uses TEXT ID and nullable INTEGER
`company_id`. The one active global Super Admin has `company_id=NULL`
and shares a normalized email with one other app profile. The existing
Supabase Auth **app_metadata**, not browser metadata or email text, already
contains a complete canonical `ai_task_user_id`, `ai_task_role=super_admin`,
`ai_task_company_id=@NULL@` pin matching that global Owner. The existing DEV
Google OAuth login independently authenticates the Google token via
`supabase.auth.getUser` and queries the exact canonical profile.

The B001-06 operator preflight and email-OTP issue/confirm now reuse the
same pin logic. Duplicate normalized email cannot pick the first profile:
the verifier must re-query the current database by **verified Google email
AND exact TEXT profile ID**, then match active/role/status, nullable company,
signed app JWT ID, verified provider email and full trusted app_metadata pin.
Without a valid complete pin, duplicates still fail closed. Numeric company
tenants, mismatched signed JWT, stale Google or wrong profile cannot borrow
the Owner OTP. Global `company_id=NULL` is accepted only for `super_admin`
when the source roles and signature already prove it; this does not mint
another role, create a new account, or add Owner approval.

All real OTP, durable consent, claim, worker and PROD feature gates remain
default-OFF. A real email test must be initiated by the genuine Owner's
fresh Google session and backed by the separately authenticated 90-second
source-only review manifest. No database rows or Auth metadata were changed
to repair canonical identity.
