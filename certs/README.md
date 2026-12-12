# Supabase PostgreSQL CA trust

`supabase-prod-ca-2021.crt` is public trust material, not a credential.

- Source: Supabase's public certificate download, retrieved over HTTPS from `https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt`.
- Subject / issuer: `Supabase Root 2021 CA` (self-signed root).
- Validity: 2021-04-28 through 2031-04-26.
- SHA-256 file digest: `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.
- SHA-256 certificate fingerprint: `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`.

The runtime helper also pins the certificate's SHA-256 fingerprint and rejects any other valid CA. CA rotation therefore requires a reviewed source update. The certificate was checked with OpenSSL and then used in a credential-free PostgreSQL STARTTLS handshake from the same Node 24 image family as the DEV API. The actual Supavisor hostname validated successfully with TLS 1.3; an unrelated system CA bundle and an incorrect hostname were both rejected. No database startup/authentication packet, password, or SQL was sent during these TLS checks.

Supabase recommends `verify-full` with the project CA certificate. See:
- https://supabase.com/docs/guides/platform/ssl-enforcement
- https://supabase.com/docs/guides/database/psql

Recheck the certificate fingerprint and validity before any future CA rotation. Never set `rejectUnauthorized: false` as a fallback.

The only plaintext exception is a loopback database host when `NODE_ENV=test`, or when both `NODE_ENV=development` and `APP_ENV=development` with `DB_SSL=false`. Loopback test databases default to plaintext because disposable test servers may not expose TLS. Remote Supabase hosts remain TLS-only regardless of environment, and production loopback connections cannot disable TLS.
