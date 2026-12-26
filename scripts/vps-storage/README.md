# DEV VPS storage metadata

The inventory remains GET-only and every item is protected. Commit metadata
is informational: a GitHub match is not deployment evidence, repository
ownership proof, Final ACK, a deletion permit, or an AI Task job ID.

The host-side proposal generator reads the validated root-owned audit
snapshot and queries the official GitHub API for full SHAs in
Travelintrips/Sport-Center-Admin. Only an unambiguous PR association for
that repository is displayed. No artifact repository config is executed.
A separate, least-privilege read-only GitHub credential is recommended for
routine operation; never mount a GitHub credential into the application.

From a reviewed source checkout on the authorized DEV host, an operator
can generate a proposal with:

    umask 077
    proposal="$(mktemp)"
    python3 -I -B scripts/vps-storage/github-metadata.py > "$proposal"

The generator only emits a proposal, and does not install anything.
After review and explicit DEV activation, the trusted host operator may
publish it atomically as root:root mode 0600 in the existing root:root
0700 audit directory, using filename verified-metadata-v1.json. Keep the
original audit and authorization controls unchanged. Refresh metadata
before its 24-hour freshness limit; stale, absent, malformed, ambiguous,
wrong-path or wrong-SHA metadata falls back to unknown. Do not use legacy
SHA-only verified-pr-map.json as provenance.

The application must not gain a GitHub token, deletion permission, or a
new runtime network dependency as part of this change.
