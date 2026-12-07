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
