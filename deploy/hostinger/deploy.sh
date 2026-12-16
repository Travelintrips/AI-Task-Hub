#!/usr/bin/env bash
set -euo pipefail

TARGET="${1:-}"
case "$TARGET" in
  production)
    BRANCH="main"
    DEFAULT_APP_ROOT="$HOME/apps/ai-task/production"
    DEFAULT_COMPOSE_ENV="/etc/ai-task/compose.production.env"
    ;;
  development)
    BRANCH="develop"
    DEFAULT_APP_ROOT="$HOME/apps/ai-task/development"
    DEFAULT_COMPOSE_ENV="/etc/ai-task/compose.development.env"
    ;;
  *)
    echo "Usage: $0 <production|development>" >&2
    exit 2
    ;;
esac

# Never allow an unpinned development deployment, including direct shell use.
# GitHub Actions performs the independent exact-SHA full-CI proof beforehand;
# this local check is a necessary pin, not a signed proof by itself.
if [ "$TARGET" = "development" ] &&
   [[ ! "${AI_TASK_DEV_EXPECTED_SHA:-}" =~ ^[a-f0-9]{40}$ ]]; then
  echo "DEV_RELEASE_EXPECTED_SHA_REQUIRED" >&2
  exit 1
fi

APP_ROOT="${AI_TASK_APP_ROOT:-$DEFAULT_APP_ROOT}"
COMPOSE_ENV="${AI_TASK_COMPOSE_ENV:-$DEFAULT_COMPOSE_ENV}"
REPO_URL="${AI_TASK_REPO_URL:-https://github.com/Travelintrips/AI-Task-Hub.git}"

command -v git >/dev/null 2>&1 || { echo "git is required" >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "docker is required" >&2; exit 1; }

if [ ! -f "$COMPOSE_ENV" ]; then
  echo "Missing compose env: $COMPOSE_ENV" >&2
  exit 1
fi

mkdir -p "$(dirname "$APP_ROOT")"

if [ ! -d "$APP_ROOT/.git" ]; then
  git clone --branch "$BRANCH" --single-branch "$REPO_URL" "$APP_ROOT"
fi

cd "$APP_ROOT"
# Both GitHub Actions and manual DEV deployment must preserve local work.
# Do not print filenames: they may contain sensitive work-in-progress.
if [ "$TARGET" = "development" ]; then
  DEV_DIRTY_WORKTREE="$(git status --porcelain=v1 --untracked-files=all)" || {
    echo "DEV_RELEASE_WORKTREE_STATUS_UNAVAILABLE" >&2
    exit 1
  }
  if [ -n "$DEV_DIRTY_WORKTREE" ]; then
    echo "DEV_RELEASE_DIRTY_WORKTREE_BLOCKED" >&2
    exit 1
  fi
fi
git fetch origin "$BRANCH"

# Development release workflows pin a CI-verified SHA, even if develop moves
# between the initial SSH checkout and this script's own git refresh.
# This is opt-in for DEV; production source checkout remains unchanged.
if [ "$TARGET" = "development" ]; then
  if [ "$(git rev-parse "origin/$BRANCH")" != "$AI_TASK_DEV_EXPECTED_SHA" ]; then
    echo "DEV_RELEASE_SHA_CHANGED_DURING_DEPLOY" >&2
    exit 1
  fi
fi

git checkout -B "$BRANCH" "origin/$BRANCH"
git reset --hard "origin/$BRANCH"

if [ "$TARGET" = "development" ] &&
   [ "$(git rev-parse HEAD)" != "$AI_TASK_DEV_EXPECTED_SHA" ]; then
  echo "DEV_RELEASE_HEAD_MISMATCH_AFTER_CHECKOUT" >&2
  exit 1
fi

set -a
. "$COMPOSE_ENV"
set +a

if [ -z "${APP_ENV_FILE:-}" ] || [ ! -f "$APP_ENV_FILE" ]; then
  echo "Missing application env file: ${APP_ENV_FILE:-<unset>}" >&2
  exit 1
fi
if [ -z "${HOST_PORT:-}" ] || [ -z "${CONTAINER_NAME:-}" ]; then
  echo "HOST_PORT and CONTAINER_NAME must be set in $COMPOSE_ENV" >&2
  exit 1
fi

COMPOSE_FILES=(-f deploy/hostinger/docker-compose.yml)
if [ "$TARGET" = "development" ] &&
   [ "${GPT02_PUBLIC_TRUST_MOUNT_ENABLED:-false}" = "true" ]; then
  TRUST_OVERRIDE="deploy/hostinger/docker-compose.development.trust.yml"
  TRUST_DIR="${GPT02_PUBLIC_TRUST_DIR_HOST:-/run/credentials/gpt02-dev}"
  TRUST_CONFIG_DIR="${GPT02_PUBLIC_TRUST_CONFIG_DIR_HOST:-/etc/gpt02-dev}"
  if [ ! -f "$TRUST_OVERRIDE" ] ||
     [ ! -d "$TRUST_DIR" ] ||
     [ ! -f "$TRUST_CONFIG_DIR/trust-fingerprints.json" ]; then
    echo "GPT02 DEV public trust mount requested but reviewed public trust is incomplete." >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$TRUST_OVERRIDE")
fi

# Reuse existing, root-protected B001-06 DEV credentials with OTP/consent OFF.
# Explicit host opt-in survives both manual and GitHub workflow_dispatch deploys.
# This adds no account, key, model invocation, mail or DB action by itself.
if [ "$TARGET" = "development" ] &&
   [ "${B00106_OWNER_RUNTIME_STAGING_ENABLED:-false}" = "true" ]; then
  if [ "${B00106_OWNER_REVIEW_MOUNT_ENABLED:-false}" = "true" ]; then
    echo "B00106 duplicate review mount not permitted with runtime staging." >&2
    exit 1
  fi
  B00106_STAGE_OVERRIDE="/etc/ai-task/b00106-owner-otp/compose-otp-disabled-stage.yml"
  if [ ! -f "$B00106_STAGE_OVERRIDE" ]; then
    echo "B00106 DEV runtime staging file missing." >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$B00106_STAGE_OVERRIDE")
  # This pipeline validates the resolved 27 fields and Linux root custody.
  # JSON contains secrets only in the pipe; do not log, persist or echo it.
  if ! docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" config --format json |
     python3 -B scripts/dev/b00106-existing-runtime-staging-preflight.py; then
    echo "B00106 existing-runtime staging denied before Docker build." >&2
    exit 1
  fi
fi

# An explicit, root-controlled DEV-only consent HTTP activation may be layered
# AFTER the original OFF-only staging proof. It never changes the default
# staging mode, and cannot grant Owner approval, claim, worker, ACK or PROD.
# No root-owned activation override means NO activation, even if requested.
if [ "$TARGET" = "development" ] &&
   [ "${B00106_DEV_CONSENT_HTTP_ACTIVATION_ENABLED:-false}" = "true" ]; then
  if [ "${B00106_OWNER_RUNTIME_STAGING_ENABLED:-false}" != "true" ]; then
    echo "B00106_CONSENT_DEV_STAGING_REQUIRED" >&2
    exit 1
  fi
  CONSENT_OVERRIDE="/etc/ai-task/b00106-owner-otp/compose-otp-consent-dev.yml"
  if [ ! -f "$CONSENT_OVERRIDE" ]; then
    echo "B00106_CONSENT_ROOT_ACTIVATION_OVERRIDE_MISSING" >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$CONSENT_OVERRIDE")
  # Revalidate final compose (includes root-held secrets) exclusively in the
  # pipe; never echo, persist or expand it into the shell's diagnostics.
  if ! docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" config --format json |
     python3 -B scripts/dev/b00106-consent-activation-preflight.py; then
    echo "B00106_DEV_CONSENT_ACTIVATION_DENIED_BEFORE_BUILD" >&2
    exit 1
  fi
fi

# B001-06 historical review renewal is a SEPARATE DEV-only opt-in.
# The exact, root-owned consent override above must stay byte-for-byte
# unchanged; never add renewal flags to it or weaken its custody gate.
# This overlay only makes existing DEV Owner OTP review evidence renewable:
# it never sends OTP, records Owner approval, claims work, or touches PROD.
if [ "$TARGET" = "development" ] &&
   [ "${B00106_DEV_REVIEW_RENEWAL_ACTIVATION_ENABLED:-false}" = "true" ]; then
  if [ "${B00106_OWNER_RUNTIME_STAGING_ENABLED:-false}" != "true" ] ||
     [ "${B00106_DEV_CONSENT_HTTP_ACTIVATION_ENABLED:-false}" != "true" ]; then
    echo "B00106_RENEWAL_REQUIRES_VERIFIED_CONSENT_STAGE" >&2
    exit 1
  fi
  RENEWAL_OVERRIDE="/etc/ai-task/b00106-owner-otp/compose-review-renewal-dev.yml"
  if [ ! -f "$RENEWAL_OVERRIDE" ] || [ -L "$RENEWAL_OVERRIDE" ]; then
    echo "B00106_RENEWAL_ROOT_OVERLAY_MISSING" >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$RENEWAL_OVERRIDE")
  # Only check the pre-Issue1947 Compose stage: Issue1947 has its own
  # separately verified RW receipt mount that must not weaken this check.
  if ! docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" config --format json |
     python3 -B scripts/dev/b00106-review-renewal-activation-preflight.py; then
    echo "B00106_RENEWAL_DEV_ACTIVATION_DENIED_BEFORE_BUILD" >&2
    exit 1
  fi
fi

# B001-06 independent review mount remains a separate DEV-only choice.
# An absent or unsafe host manifest must deny BEFORE docker build/up.
if [ "$TARGET" = "development" ] &&
   [ "${B00106_OWNER_REVIEW_MOUNT_ENABLED:-false}" = "true" ]; then
  B00106_REVIEW_OVERRIDE="deploy/hostinger/docker-compose.development.b00106-review.yml"
  B00106_REVIEW_DIR="/etc/ai-task/b00106-owner-otp"
  B00106_REVIEW_FILE="$B00106_REVIEW_DIR/review.json"
  if [ ! -f "$B00106_REVIEW_OVERRIDE" ] ||
     [ ! -d "$B00106_REVIEW_DIR" ] ||
     [ -L "$B00106_REVIEW_DIR" ] ||
     [ ! -f "$B00106_REVIEW_FILE" ] ||
     [ -L "$B00106_REVIEW_FILE" ] ||
     [ ! -d /etc/ai-task ] ||
     [ -L /etc/ai-task ]; then
    echo "B00106 DEV review mount blocked: trusted root-owned manifest missing." >&2
    exit 1
  fi
  if [ "$(stat -c '%u:%g:%a' /etc/ai-task)" != "0:0:750" ] ||
     [ "$(stat -c '%u:%g:%a' "$B00106_REVIEW_DIR")" != "0:1000:750" ] ||
     [ "$(stat -c '%u:%g:%a:%h' "$B00106_REVIEW_FILE")" != "0:1000:640:1" ]; then
    echo "B00106 DEV review mount blocked: root/service group custody mismatch." >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$B00106_REVIEW_OVERRIDE")
fi

# Issue1947 Phase-0: opt-in DEV-only receipt staging with the feature OFF.
# All credential contents stay root-only on the VPS and flow to Compose only
# through stdin; no change to B001-06, legacy OTP, migration, or PROD.
# Staging alone CANNOT authorize Owner OTP or Core Phase-0 release.
if [ "$TARGET" = "development" ] &&
   [ "${ISSUE1947_PHASE0_RUNTIME_STAGING_ENABLED:-false}" = "true" ]; then
  ISSUE1947_STAGE_OVERRIDE="/etc/ai-task/issue1947-preconsent/compose-preconsent-disabled-stage.yml"
  ISSUE1947_STAGE_ENV="/etc/ai-task/issue1947-preconsent.staged.env"
  ISSUE1947_RECEIPT_DIR="/var/lib/cst-issue1947-preconsent"
  if [ ! -f "$ISSUE1947_STAGE_OVERRIDE" ] ||
     [ -L "$ISSUE1947_STAGE_OVERRIDE" ] ||
     [ ! -f "$ISSUE1947_STAGE_ENV" ] ||
     [ -L "$ISSUE1947_STAGE_ENV" ] ||
     [ ! -d "$ISSUE1947_RECEIPT_DIR" ] ||
     [ -L "$ISSUE1947_RECEIPT_DIR" ]; then
    echo "ISSUE1947_DEV_ROOT_CUSTODY_PRECHECK_DENIED" >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$ISSUE1947_STAGE_OVERRIDE")
  if ! docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" config --format json |
     python3 -B scripts/dev/issue1947-preconsent-staging-preflight.py; then
    echo "ISSUE1947_DEV_PRECONSENT_DEFAULT_OFF_STAGING_DENIED" >&2
    exit 1
  fi
  # B001-06's original preflight remains unchanged and passes BEFORE
  # this overlay. Its global "all mounts read-only" rule cannot be re-run
  # after adding the dedicated Issue1947 RW receipt bind. Instead the new
  # preflight pins the added root-only override to EXACTLY one env_file and
  # that one RW bind, permits ONLY Issue1947 keys in the staging env_file,
  # and rejects final B001-06 claim/worker/ACK flags if they differ from OFF.
  echo "ISSUE1947_DEV_PRECONSENT_DEFAULT_OFF_STAGE_VERIFIED"
fi

# Issue1947 Owner email OTP HTTP is a separate, default-OFF DEV admission.
# The OFF staging + custody gate above must pass first. Only the exact
# root-owned, one-variable overlay may enable the already-authenticated
# issue/confirm route; no OTP is sent by deployment and no Core release occurs.
if [ "$TARGET" = "development" ] &&
   [ "${ISSUE1947_DEV_PRECONSENT_HTTP_ACTIVATION_ENABLED:-false}" = "true" ]; then
  if [ "${ISSUE1947_PHASE0_RUNTIME_STAGING_ENABLED:-false}" != "true" ]; then
    echo "ISSUE1947_DEV_PRECONSENT_ACTIVATION_REQUIRES_STAGING" >&2
    exit 1
  fi
  ISSUE1947_ON_OVERRIDE="/etc/ai-task/issue1947-preconsent/compose-preconsent-owner-otp-dev.yml"
  if [ ! -f "$ISSUE1947_ON_OVERRIDE" ] || [ -L "$ISSUE1947_ON_OVERRIDE" ]; then
    echo "ISSUE1947_DEV_OWNER_HTTP_ROOT_ON_OVERLAY_ABSENT" >&2
    exit 1
  fi
  COMPOSE_FILES+=(-f "$ISSUE1947_ON_OVERRIDE")
  if ! docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" config --format json |
     python3 -B scripts/dev/issue1947-preconsent-activation-preflight.py; then
    echo "ISSUE1947_DEV_OWNER_HTTP_AUTHENTICATED_ADMISSION_DENIED" >&2
    exit 1
  fi
  echo "ISSUE1947_OWNER_HTTP_DEV_ACTIVATION_VERIFIED"
fi

# Separate recovery consent overlay. Existing DEV staging checks above remain
# unchanged. No activation unless the reviewed source is the exact build SHA
# and the already-reviewed root-owned host read socket is present.
if [ "$TARGET" = "development" ] &&
   [ "${B00106_RECOVERY_RUNTIME_ACTIVATION_ENABLED:-false}" = "true" ]; then
  if [ "${B00106_OWNER_RUNTIME_STAGING_ENABLED:-false}" != "true" ] ||
     [ "${B00106_DEV_CONSENT_HTTP_ACTIVATION_ENABLED:-false}" != "true" ] ||
     [[ ! "${B00106_RECOVERY_REVIEW_PR:-}" =~ ^[1-9][0-9]{0,8}$ ]] ||
     [[ ! "${B00106_RECOVERY_REVIEW_HEAD:-}" =~ ^[a-f0-9]{40}$ ]] ||
     [ "${B00106_RECOVERY_REVIEW_MERGE:-}" != "$AI_TASK_DEV_EXPECTED_SHA" ] ||
     [ ! -S /run/cst-b00106-recovery/read.sock ] ||
     [ -L /run/cst-b00106-recovery ] || [ -L /run/cst-b00106-recovery/read.sock ] ||
     [ "$(stat -c '%u:%a' /run/cst-b00106-recovery)" != "0:755" ] ||
     [ "$(stat -c '%u:%g:%a' /run/cst-b00106-recovery/read.sock)" != "0:1000:660" ]; then
    echo "B00106_RECOVERY_REVIEWED_DEV_SOCKET_OR_BUILD_REQUIRED" >&2
    exit 1
  fi
  export B00106_RECOVERY_REVIEW_PR B00106_RECOVERY_REVIEW_HEAD B00106_RECOVERY_REVIEW_MERGE
  COMPOSE_FILES+=(-f deploy/hostinger/docker-compose.development.b00106-recovery.yml)
fi

# Resolve the protected successor overlays only after the ordinary staging
# checks. The planner never edits the host's approval or activation files.
if [ "$TARGET" = "development" ]; then
  DEV_BASE_FILES=("${COMPOSE_FILES[@]}")
  dev_compose_plan() {
    python3 -I -B scripts/dev/hostinger-dev-compose.py "$1" \
      "$AI_TASK_DEV_EXPECTED_SHA" "$COMPOSE_ENV" "${DEV_BASE_FILES[@]}"
  }
  DEV_PLAN="$(dev_compose_plan before)" || exit 1
  mapfile -t DEV_LINES <<< "$DEV_PLAN"
  case "${DEV_LINES[0]}" in
    CURRENT) echo "DEV_ALREADY_RUNNING_REVIEWED_SHA" ;;
    BASE) ;;
    PRESERVE\ *)
      for overlay in "${DEV_LINES[@]:1}"; do
        COMPOSE_FILES+=(-f "$overlay")
      done ;;
    *) echo "DEV_INVALID_COMPOSE_PLAN" >&2; exit 1 ;;
  esac
fi

# An already-current DEV still has to pass the ordinary trust and health checks.
if [ "$TARGET" != "development" ] || [ "$DEV_PLAN" != "CURRENT" ]; then
  BUILD_ARGS=()
  if [ "$TARGET" = "development" ]; then
    BUILD_ARGS+=(--build-arg "AI_TASK_DEV_BUILD_SHA=$AI_TASK_DEV_EXPECTED_SHA")
  fi

  # DEV-only: use the verified locally imported Node 24 base if Docker Hub TLS is unavailable.
  # Classic Docker builder honors local FROM images; BuildKit may still query registry metadata.
  # This does not change production builds or Docker daemon configuration.
  if [ "$TARGET" = "development" ] &&
     [ "$(docker image inspect node:24-bookworm-slim --format '{{.Id}}' 2>/dev/null || true)" = "sha256:54fd1466908ea9171d0428d28601c3e8195c3481f30c194c1d03560339b7a70c" ]; then
    export DOCKER_BUILDKIT=0
    echo "DEV verified local Node 24 base available; using classic builder to avoid registry metadata timeout."
  fi
  echo "Building AI Task Hub image (bounded to 12 minutes)..."
  if ! timeout --foreground --kill-after=30s 12m docker compose \
    --env-file "$COMPOSE_ENV" \
    "${COMPOSE_FILES[@]}" \
    build "${BUILD_ARGS[@]}"; then
    echo "Docker build failed or exceeded 12 minutes; keeping the current container untouched." >&2
    docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" ps >&2 || true
    exit 1
  fi

  if [ "$TARGET" = "development" ]; then
    AFTER_BUILD="$(dev_compose_plan after)" || exit 1
    if [ "$DEV_PLAN" != "$AFTER_BUILD" ] ||
       [ "$(git rev-parse HEAD)" != "$AI_TASK_DEV_EXPECTED_SHA" ]; then
      echo "DEV_COMPOSE_CHANGED_DURING_BUILD" >&2
      exit 1
    fi
  fi

  if [ "$TARGET" = "development" ] && [[ "$DEV_PLAN" == PRESERVE* ]]; then
    docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" \
      up -d --no-build --pull never app
  else
    docker compose \
      --env-file "$COMPOSE_ENV" \
      "${COMPOSE_FILES[@]}" \
      up -d --remove-orphans
  fi

  # DEV-only private bridge: attach AI Task to the existing AI Core worker network.
  # Production is intentionally excluded.
  if [ "$TARGET" = "development" ] && docker network inspect ai-core-workers_control >/dev/null 2>&1; then
    docker network connect ai-core-workers_control "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi

  # DEV-only: restore the private AI Task -> CST WA Gateway link whenever
  # Docker Compose recreates the DEV app. This does not enable the gateway,
  # create a WhatsApp session, send messages, or touch production containers.
  # Link only if explicitly configured and the dedicated DEV helper exists.
  if [ "$TARGET" = "development" ] &&
     grep -qx 'AI_CORE_JOB_WA_ENABLED=true' "$APP_ENV_FILE" &&
     [ -f /opt/cst-wa-gateway-dev/deploy/connect-ai-core-dev-private.sh ]; then
    echo "Restoring private AI Task DEV -> WhatsApp Gateway DEV connectivity..."
    if ! bash /opt/cst-wa-gateway-dev/deploy/connect-ai-core-dev-private.sh; then
      echo "WARNING: WhatsApp DEV private link failed; notification delivery is unavailable." >&2
    fi
  fi
fi

for attempt in $(seq 1 45); do
  status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$CONTAINER_NAME" 2>/dev/null || true)"
  if [ "$status" = "healthy" ]; then
    if [ "$TARGET" = "production" ]; then
      echo "Running production database readiness check..."
      if ! docker exec "$CONTAINER_NAME" node -e '
        fetch("http://127.0.0.1:8080/api/readyz")
          .then(async (res) => {
            const body = await res.text();
            if (!res.ok) throw new Error("HTTP " + res.status + " " + body);
            console.log("AI_TASK_DB_READY", body);
          })
          .catch((err) => {
            console.error("AI_TASK_DB_NOT_READY", err.message);
            process.exit(1);
          });
      '; then
        echo "Production database readiness check failed" >&2
        docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" logs --tail=120 app >&2
        exit 1
      fi
    fi
    # DEV opt-in only: validate the *mounted* public roots inside the running
    # application container before reporting the deployment ready. This never
    # reads private credentials, signs, changes DB state or grants dispatch.
    if [ "$TARGET" = "development" ] &&
       [ "${GPT02_PUBLIC_TRUST_MOUNT_ENABLED:-false}" = "true" ]; then
      if ! docker exec -i "$CONTAINER_NAME" node - <<'GPT02_TRUST_VERIFY_JS'
const fs = require("node:fs");
const crypto = require("node:crypto");
const root = "/run/credentials/gpt02-dev";
const manifestPath = "/etc/gpt02-dev/trust-fingerprints.json";
const names = {
  approval: "approval-public.pem",
  hub: "hub-identity-public.pem",
  core: "core-identity-public.pem",
  issuer: "issuer-public.pem",
};
const deny = (code) => { throw Error(code); };
try {
  const dir = fs.lstatSync(root);
  if (!dir.isDirectory() || dir.isSymbolicLink() || dir.uid !== process.getuid() ||
      (dir.mode & 0o077) !== 0) deny("PUBLIC_TRUST_DIRECTORY_UNSAFE");
  const files = fs.readdirSync(root).sort();
  const expected = Object.values(names).sort();
  if (JSON.stringify(files) !== JSON.stringify(expected))
    deny("PUBLIC_TRUST_UNEXPECTED_FILES");
  const manifestStat = fs.lstatSync(manifestPath);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() ||
      manifestStat.uid !== 0 || manifestStat.nlink !== 1 ||
      (manifestStat.mode & 0o022) !== 0)
    deny("PUBLIC_TRUST_MANIFEST_UNSAFE");
  const pins = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const roles = Object.keys(names);
  if (!pins || Array.isArray(pins) ||
      JSON.stringify(Object.keys(pins).sort()) !== JSON.stringify([...roles].sort()))
    deny("PUBLIC_TRUST_MANIFEST_INVALID");
  const fingerprints = [];
  for (const role of roles) {
    const path = `${root}/${names[role]}`;
    const stat = fs.lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
        stat.uid !== process.getuid() || (stat.mode & 0o177) !== 0)
      deny("PUBLIC_TRUST_KEY_FILE_UNSAFE");
    const key = crypto.createPublicKey(fs.readFileSync(path, "utf8"));
    if (key.asymmetricKeyType !== "ed25519") deny("PUBLIC_TRUST_NOT_ED25519");
    const digest = crypto.createHash("sha256")
      .update(key.export({ format: "der", type: "spki" })).digest("hex");
    if (typeof pins[role] !== "string" || pins[role] !== digest)
      deny("PUBLIC_TRUST_FINGERPRINT_MISMATCH");
    fingerprints.push(digest);
  }
  if (new Set(fingerprints).size !== 4) deny("PUBLIC_TRUST_KEYS_NOT_INDEPENDENT");
  console.log("GPT02_DEV_PUBLIC_TRUST_VERIFIED_FOUR_ROOTS_NO_DISPATCH");
} catch (err) {
  console.error("GPT02_DEV_PUBLIC_TRUST_FAILED:" + (err.code || err.message));
  process.exitCode = 2;
}
GPT02_TRUST_VERIFY_JS
      then
        echo "GPT02 DEV public trust verification failed; deployment remains NO-GO." >&2
        exit 1
      fi
    fi

    if [ "$TARGET" = "development" ]; then
      if ! docker exec "$CONTAINER_NAME" node -e '
        fetch("http://127.0.0.1:8080/api/healthz", { signal: AbortSignal.timeout(5000) })
          .then((res) => {
            if (!res.ok || res.headers.get("x-cst-commit-sha") !== process.argv[1]) {
              throw new Error("DEV_RUNTIME_SHA_MISMATCH");
            }
          })
          .catch(() => { process.exitCode = 1; });
      ' "$AI_TASK_DEV_EXPECTED_SHA"; then
        echo "DEV_RUNTIME_SHA_VERIFICATION_FAILED" >&2
        exit 1
      fi
    fi

    echo "AI Task Hub $TARGET is healthy on 127.0.0.1:$HOST_PORT"
    docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" ps
    exit 0
  fi
  if [ "$status" = "unhealthy" ] || [ "$status" = "exited" ]; then
    break
  fi
  sleep 2
done

echo "Health check failed for $TARGET" >&2
docker compose --env-file "$COMPOSE_ENV" "${COMPOSE_FILES[@]}" logs --tail=200 app >&2
exit 1
