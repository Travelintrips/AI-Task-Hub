# B001-06 — minimal custodian and collector role plan

**Status: proposal only; no account or machine changes authorized.**  
**Scope: CST-DEV / B001-06 only. PROD excluded.**

## Goal

Keep the existing three-identity design and avoid introducing new accounts, groups, authentication systems, or parallel approval flows. Reuse existing local identities, but do not activate them until the required gates are approved.

## Minimal role separation

| Existing identity | Intended role | Required boundary |
|---|---|---|
| `cstdev_sign_security` (SID ending 1007) | Security custodian candidate | Holds custody/recovery responsibility; not the routine collector process and not the reviewer |
| `cstdev_sign_reviewer` (SID ending 1009) | Independent reviewer candidate | Reads evidence and verifies receipts; no private-key signing, key deletion, DACL changes, DB writer, claim or ACK |
| `CST_B00106_COLLECTOR` (SID ending 1010) | Native execution collector | Standard user only; may perform the narrowly approved signing operation only after a provider-specific minimum access mask is independently proven |

No new local users or groups are proposed. Do not add any of these identities to local Administrators or Remote Desktop Users.

## Keep the workflow simple

1. **Source and protocol work:** ChatGPT engineering prepares code and test vectors; CI validates source. No Windows account changes are needed for this phase.
2. **Custody design review:** an independent Windows security reviewer confirms the Software KSP access mask and custodian recovery semantics. If this cannot be established, stop the Software KSP route rather than guess a rights mask.
3. **One controlled Windows QA:** use one disposable machine-scope key. Custodian creates/sets it, collector token opens/signs, reviewer checks evidence, and the custodian cleans it up. Each identity uses its own real Windows token.
4. **Operational enrollment:** only after QA and review pass, request separate Owner approval for the exact account settings, logon rights, key name, DACL, and trust pin. No blanket approval.
5. **Native OpenClaw evidence:** collector captures the existing SOLVE/EXECUTE output and receipts. Existing independent receiver/observer and Owner gates remain unchanged.

## Explicit non-goals

- No new authentication or approval framework.
- No password reset or password-policy change.
- No TPM requirement.
- No enabling accounts, changing group memberships, user-right assignments, scheduled tasks, services, or credentials under this proposal.
- No persistent/operational key creation or trust enrollment.
- No weakening or changing the v1 Ed25519 verifier.
- No database, feature flag, claim, worker dispatch, result, ACK, deployment or PROD changes.

## Current verified facts

- All three candidate accounts currently remain Disabled.
- `cstdev_sign_security` and `cstdev_sign_reviewer` currently have no local group memberships.
- `CST_B00106_COLLECTOR` is a member of local `Users` only.
- A disposable machine-scope Microsoft Software KSP P-256 key can be created, assigned a three-ACE DACL, read back and used for Administrator signing; private export is denied.
- The last diagnostic used `FA` for all three ACEs, which read back as broad mask `0xD01F01FF`. This is not acceptable as the operational collector ACL.
- The exact disposable key was deleted.
- Software-KSP-specific generic access mapping and actual collector-token open/sign/deny behavior remain unproven.
- Existing v1 origin verifier remains Ed25519-only. ECDSA is a separate proposed v2 protocol and has not been implemented.

## Gate to proceed

The only next technical gate is an independent, provider-specific Windows security review of Software KSP access rights and the custodian recovery model. No account or key change is permitted until that review defines a narrow descriptor and the Owner separately approves the exact test setup.

B001-06 remains `PENDING`; Batch 001 remains `5/12 PASS`.
