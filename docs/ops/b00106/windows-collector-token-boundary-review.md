# B001-06 — independent Windows collector token, CST-DEV only

**Not enabled, no private key, no signing, no worker, no claim or ACK.**

The DELL local account `CST_B00106_COLLECTOR` was staged by an
Administrator as **Disabled**, non-Administrator, no privileged groups.
It has its own Windows SID, distinct from the Desktop Commander user's
token. The directory `C:\ProgramData\CST-AI-Core\B00106-Origin-Collector`
has restrictive ACLs that correctly deny ordinary Desktop Commander access.

`scripts/dev/b00106-postnative-windows-collector-token.mjs` is a
read-only, default-OFF identity prerequisite. It uses fixed Windows system
commands to independently obtain the current process SID, the SID of the
exact named local account, its enabled/local state, and OS token groups.
It denies ordinary Desktop Commander, disabled accounts, wrong SID, nonlocal
accounts, Administrator/remote-management tokens, malformed facts, and all
non-DEV/non-Windows execution. It accepts mock data **only in tests**.

The account's actual SID is not stored in GitHub. The gate returns no
permission to sign, emit results or ACK, issue claims or accept Owner work.

**Still blocked:** independently reviewed Ed25519 private-key custody and
public trust pin, actual DELL native SOLVE/EXECUTE receipts, authenticated
publisher transfer, distinct LOGIN credentials for the NOLOGIN PostgreSQL
writers, fresh custodian/Owner authorization and one legitimate claim4.
The existing DELL RSA device certificate is not an Ed25519 origin key.

**Windows caution:** Microsoft documents that a Task Scheduler S4U
passwordless logon has no network or encrypted-file access. In particular,
it must not be assumed to work with user-scoped DPAPI private keys.
The account is still disabled and no scheduled task or signer is installed.

To test: `node --test scripts/dev/b00106-postnative-windows-collector-token.test.mjs`.
Explicit CLI `node scripts/dev/b00106-postnative-windows-collector-token.mjs read-only`
is NO_GO by default; it never creates evidence or a private key.
