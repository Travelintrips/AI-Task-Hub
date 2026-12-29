# B001-06 CST-DEV GitHub App review authentication — source only

Checkpoint: B001-06 replacement, PR #473 merge
`034f099cc134065714c075da11d70cfce74da9b6`.
CST Global Development SOP 1.1.0 (13 Dec 2026), Core-AI-Foundation commit
`296a332abe86e60e3e88c3d014c3909a4bfcb257`.
Classification: critical — authentication and independent review gate.
Observed live blocker: unauthenticated GitHub API limit 60, remaining 0, HTTP 403.
Owner authorized source repair and local test/PR preparation, not merge or deployment.

The optional server-only authentication adapter does not alter review selection,
exact head/merge/CI binding, current evidence WeakMap or 30-second freshness.
No database/schema/OTP/worker/ACK change. Public read remains the default until
explicit DEV configuration. When auth is enabled it fails closed: no anonymous
fallback, no generated review or cached review approval.

## Future separately authorized DEV configuration

Create a dedicated GitHub App installed only on Travelintrips/AI-Task-Hub.
Repository permissions: Pull requests read, Checks read, Metadata read only.
No Contents write, Actions write, merge, approval or administration.
The app uses a signed RS256 JWT only for GitHub's fixed installation-token
endpoint; the request explicitly restricts the named repository and read
permissions. Validate the returned repository, permissions and expiry before
using the token. The credential alone is cached in process memory, refreshed
before expiry; all review evidence is fetched anew. No retries on denied
access or rate limit, no redirect, token or private key in logs.

Set `B00106_GITHUB_APP_REVIEW_AUTH_ENABLED=true`, `B00106_GITHUB_APP_ID`,
`B00106_GITHUB_APP_INSTALLATION_ID` only in CST-DEV. Both APP_ENV and NODE_ENV
must be development. Store the private key in a regular private file with
owner matching the reader process and mode 0400 or 0600. For the application
use a read-only private mount at
`/run/credentials/b00106-github-review-app-key`; for the checkpoint service
use LoadCredentialEncrypted with the same credential name and the systemd
CREDENTIALS_DIRECTORY. Do not put key material in environment variables,
repository, image, browser or chat. Provisioning, unit/Compose changes,
renewal, live test and release binding require independent review and explicit
operator authorization. The current PR does not provision credentials.

Direct source tests simulate GitHub responses with synthetic RSA keys. They
check exact GETs, JWT signature, restricted token request and returned scope,
concurrency, rejection, fresh review and rate-limit behavior. They do not
prove live installation credentials. After approval, verify the three live
GETs under the read-only installation before any OTP; retain existing
independent review and all owner/worker/receiver gates.
