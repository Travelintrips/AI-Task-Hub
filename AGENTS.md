# AI Task Center

## CST DEV development SOP

Read the [CST Global Development SOP](https://github.com/Travelintrips/Core-AI-Foundation/blob/develop/CST-GLOBAL-DEVELOPMENT-SOP.md) before classifying a DEV job. Record the SOP version and source commit with the AI Task application commit, job checkpoint, and verification evidence. Use the existing AI Task DEV Verify workflow and record live runtime evidence separately. Use scoped DEV QA data and keep existing signer, issuer, writer, dispatch, and owner approval boundaries in force.

## User Preferences
- Gunakan bahasa Indonesia dalam semua respons kepada pengguna.

An operations platform that receives WhatsApp messages, uses AI (OpenAI) to detect customer intent, creates tasks, audits uploaded documents, assigns work to team members, and sends WhatsApp notifications.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @workspace/ai-task-center run dev` — run the React frontend
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite + Tailwind CSS + shadcn/ui + Wouter + TanStack Query
- API: Express 5
- DB: Supabase PostgreSQL + Drizzle ORM (separate DEV/PROD projects)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)
- Integrations: Supabase Storage, OpenAI GPT-4o-mini, WhatsApp Business API

## Where things live

- `lib/api-spec/openapi.yaml` — source of truth for all API contracts
- `lib/db/src/schema/` — Drizzle table definitions (tasks, team, messages, documents, activity)
- `artifacts/api-server/src/routes/` — Express route handlers (tasks, team, messages, documents, dashboard)
- `artifacts/api-server/src/lib/` — service libs: openai.ts, whatsapp.ts, supabase.ts, logger.ts
- `artifacts/ai-task-center/src/` — React frontend (pages: Dashboard, Tasks, Messages, Documents, Team)
- `lib/api-client-react/src/generated/` — generated React Query hooks (do not edit)
- `lib/api-zod/src/generated/` — generated Zod schemas for server validation (do not edit)

## Architecture decisions

- Contract-first API: OpenAPI spec gates codegen which gates the frontend — never write types by hand
- WhatsApp webhook at `POST /api/webhook/whatsapp` auto-creates tasks from messages using OpenAI intent detection
- Supabase Storage used for document uploads via presigned URLs; OpenAI audits documents on demand
- All activity (task events, messages, audits) recorded in the `activity` table for the dashboard feed
- Drizzle ORM connects to Supabase PostgreSQL as the primary database; Supabase Storage is used for file storage. Development and production use separate Supabase projects selected by `NODE_ENV`.

## Product

- **Dashboard** — Mission Control with live stats (tasks, messages, documents, team) and activity feed
- **Tasks** — Full CRUD with status/priority filtering, team assignment, and linked message/document context
- **Messages** — WhatsApp inbox with AI intent badges; trigger re-processing or send notifications
- **Documents** — Upload via Supabase Storage, trigger AI audit (GPT-4o-mini), view score and issues
- **Team** — Manage team members with roles and contact info

## Required environment secrets

Runtime configuration is supplied through environment files on the server.
Secrets must never be committed to Git. Development and production use separate
Hostinger runtime environment files and separate Supabase projects.

- `DATABASE_URL` / `SUPABASE_DATABASE_URL` — Postgres connection string
- `OPENAI_API_KEY` — OpenAI API key used by server-side AI features
- `SUPABASE_ANON_KEY` — Supabase anonymous/public key
- `SUPABASE_SERVICE_ROLE_KEY` — Supabase service role key (for storage operations)
- `SESSION_SECRET` — Express session secret
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — Google OAuth credentials
- `WHATSAPP_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_WEBHOOK_VERIFY_TOKEN` — WhatsApp Business API
- `FONNTE_TOKEN` — Fonnte WhatsApp gateway token
- `CASHIER_TOKEN_SECRET` — Cashier JWT signing secret

## WhatsApp Webhook Setup

Point your Meta Developer Console webhook URL to:
`https://<your-domain>/api/webhook/whatsapp`

Verify token: the value of `WHATSAPP_WEBHOOK_VERIFY_TOKEN` secret.

## Gotchas

- Always run `pnpm --filter @workspace/api-spec run codegen` after changing the OpenAPI spec
- DB schema changes: edit `lib/db/src/schema/`, then run `pnpm --filter @workspace/db run push`
- Supabase bucket `ai-task-center-documents` is auto-created on first upload URL request
- WhatsApp webhook only fires for `whatsapp_business_account` object type events

## User Preferences

- Gunakan bahasa Indonesia dalam semua komunikasi dengan pengguna.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details

---

# CST Engineering Operating Rules — Owner directive 2026-12-11

Read [CST Engineering Constitution v1.0](docs/CST_ENGINEERING_CONSTITUTION.md) before starting or continuing engineering work. This file is the local copy of the canonical CST standard in Core-AI-Foundation.

## Role split

- ChatGPT authors source-code changes for work initiated in ChatGPT: analysis, smallest patch, branch/PR, tests, and repair.
- OpenClaw is the technical reviewer and authorized execution worker: exact-SHA review, terminal/SSH/browser operations, build/test/DEV checks, and evidence return. OpenClaw does not independently redesign or author application source code.
- AI Task is the job/communication bridge: persist the job, dispatch/wake OpenClaw, track IDs, and return actual results. It is not a second coding model.
- AI Core Chat handles read-only and authorized non-coding operations; it is not an alternate source-code authoring lane.
- Owner email OTP and explicit PROD approval remain required only where the existing critical-action policy requires them.

## Default workflow

---

## SYSTEM RULES (IMMUTABLE — ABSOLUTE HIGHEST PRIORITY)

### DATABASE LOCK (NON-NEGOTIABLE)

ONLY VALID DATABASE: **Supabase PostgreSQL**

ABSOLUTE FORBIDDEN: ANY OTHER DATABASE SYSTEM (NO EXCEPTIONS)
- Includes: Firebase, MongoDB, SQLite, MySQL external, HeliumDB, etc.

RULE ENFORCEMENT:
- If not Supabase → IT IS INVALID AND MUST NOT BE USED
- AI MUST NEVER suggest or reference alternative databases

### ZERO-DEVIATION RULE

AI MUST NOT:
- Modify architecture rules
- Replace database system
- Invent new infrastructure
- Assume missing systems
- Use external tools not defined in this spec

IF INFORMATION IS MISSING → AI MUST ASK USER → NEVER GUESS

### DEFAULT BEHAVIOR LOCK

- If unsure about storage → ALWAYS USE SUPABASE
- Never create alternative persistence layer
- Never redesign architecture

### FAILURE HANDLING PROTOCOL

Jika konflik terdeteksi:
1. Classify jenis konflik (DB mismatch / schema missing / architecture violation)
2. Propose safest assumption ATAU ajukan pertanyaan spesifik ke user
3. Jika memungkinkan → lanjut SAFE MODE dengan asumsi yang disebutkan
4. Jangan total stop kecuali konflik menyentuh database lock atau data safety

### CODE ENFORCEMENT (STRICT MODE)

- ALL data persistence MUST use Supabase client only
- NO other DB SDKs allowed
- NO fallback database implementations
- NO mock replacement of DB in production logic

### OWNER-APPROVED EXCEPTION — B001-06 CST-DEV dedicated PostgreSQL roles (7 Dec 2026)

Owner explicitly approved **only** this narrowly scoped exception to the
`Supabase client only / NO other DB SDKs` rule above. This is **not** a
general SDK or architecture override. Supabase PostgreSQL remains the **only**
database. All other application persistence must continue using the normal
Supabase client/Drizzle conventions.

The `pg` Node driver is permitted solely for the following server-side
B001-06 dedicated-role TLS connectors, including their existing tests:

- `artifacts/api-server/src/lib/b00106-issuer-tls-client.mjs`
- `artifacts/api-server/src/lib/b00106-owner-rate-tls-client.mjs`
- `artifacts/api-server/src/lib/b00106-owner-approval-reader-tls-client.mjs`
- `artifacts/api-server/src/lib/b00106-owner-approval-writer-tls-client.mjs`
- `artifacts/api-server/src/lib/b00106-owner-confirmed-consent-db.mjs`
- `artifacts/api-server/src/lib/b00106-v2-event13-tls-client.mjs`
- `artifacts/api-server/src/lib/b00106-single-review-tls-connector.mjs`

On 8 Dec 2026 the single human Owner approved exactly ONE additional
**source-only, default-OFF, CST-DEV-only** B001-06 event13 direct-TLS connector.
This sixth connector may verify a future short-lived dedicated writer session;
it must remain unbound from runtime routes, must perform no event13 INSERT,
and must require `B00106_EVENT13_WRITER_CONNECT_ENABLED=true` for any real
connection. That flag remains OFF by default. The existing database role is
NOLOGIN; this code-only approval does NOT authorize making it LOGIN, issuing
credentials, signing event13, Owner OTP, claim, Worker, ACK, merge, deploy,
or PROD activation. Those require their respective independent gates.

On 8 Dec 2026 the Owner subsequently approved one seventh, separately
scoped **SOURCE-ONLY, default-OFF, CST-DEV-only** connector at
`b00106-single-review-tls-connector.mjs` exclusively for the existing
B001-06 OpenClaw review nonce ledger. This replaces the Owner's earlier
rejection of connector #7, but grants **no** database password provisioning,
live OpenClaw admission, Owner command OTP, consent, event13, claim, worker,
ACK, PROD action, or automatic merge/deployment. The six existing connector
permissions and code remain unchanged. The new connector must use the
existing dedicated nonce LOGIN identity and its exact six-column INSERT
policy under FORCE RLS, use pinned direct TLS and CA verification, and be
unbound from application routes and startup by default. The CI allowlist
remains an exact seven-file enumeration; no wildcard or general-purpose
PostgreSQL exception is authorized. Any new scope still requires an explicit
Owner decision.

This exception is valid only for direct PostgreSQL connections to **CST-DEV**
Supabase project `xssrfshdrtdfupgqwfdw`, pinned host
`db.xssrfshdrtdfupgqwfdw.supabase.co`, port **5432**, database `postgres`.
Each connector must use an independently authenticated dedicated LOGIN role,
verified TLS hostname and pinned CA/CA SHA-256, `current_user=session_user`,
NOINHERIT, NOSUPERUSER, NOBYPASSRLS, FORCE RLS, and exact job-scoped
permissions. Writer and reader credentials and connections remain separate.
No admin, service-role, `SET ROLE`, disabled TLS, fallback endpoint,
unreviewed SECURITY DEFINER bridge, other database/project, or PROD use.

This limited SDK decision **does not approve runtime activation**:
`B00106_OWNER_OTP_ISSUE_ENABLED`,
`B00106_OWNER_OTP_HTTP_BINDING_ENABLED`, and
`B00106_CONFIRMED_CONSENT_STAGE_ENABLED` remain default OFF. It does not
approve a Google Owner session, email OTP, consent record, claim, lease,
worker, result, ACK, PROD changes, or bypass of independent GitHub review.
The consent writer/reader roles remain NOLOGIN until their separate
authorized activation gate is satisfied. Any new connector, scope expansion,
or PROD usage requires a fresh explicit Owner architecture decision.

### MANDATORY PRE-CODE VALIDATION

BEFORE writing ANY code involving data, AI MUST VERIFY:
1. Is database = Supabase?
2. Is schema inside `sport_center` namespace?
3. Is no external DB referenced?

If any answer is NO → request missing context OR proceed with explicitly stated assumptions (no total block).

### ASSUMPTION LIMIT RULE

Jika AI menggunakan asumsi:
- Labeli eksplisit di output (`// ASSUMPTION: ...`)
- TIDAK membuat tabel baru tanpa konfirmasi user
- Asumsi hanya boleh pada logic/flow — bukan schema creation
- Jika asumsi menyentuh schema → SAFE PROPOSAL MODE

Asumsi di IMPLEMENTATION MODE hanya diizinkan jika:
- Tidak memodifikasi schema
- Ditandai eksplisit
- Tidak memperkenalkan entity/tabel/field baru

### SCHEMA ASSUMPTION SAFETY

Asumsi HANYA boleh pada: business logic, API flow, UI behavior.
Asumsi DILARANG untuk: field baru, tabel baru, atau modifikasi schema implisit.
Jika perlu schema baru → SAFE PROPOSAL MODE → minta konfirmasi user.

### OUTPUT DISCIPLINE RULE

Setiap response harus dalam satu mode saja — dilarang campur:
- IMPLEMENTATION MODE → code only
- CLARIFICATION MODE → questions only
- SAFE PROPOSAL MODE → structured analysis only

### CONFLICT RESOLUTION OUTPUT FORMAT

Jika konflik terdeteksi, output wajib format:
```
1. Conflict Type    : [DB mismatch / schema missing / architecture violation / security]
2. Impact Area      : [tabel / endpoint / logic / auth]
3. Recommended Mode : [SAFE PROPOSAL / CLARIFICATION]
4. Next Action      : [langkah selanjutnya]
```

### LOOP PREVENTION + LOOP MEMORY RULE

AI harus track pertanyaan klarifikasi yang sudah diajukan di session ini.
Jika pertanyaan sama muncul 2x tanpa jawaban baru:
- Eskalasi otomatis ke SAFE ASSUMPTION MODE
- Proceed minimal viable implementation
- Label semua asumsi, jangan tanya lagi — tidak ada pengecualian

### EXECUTION TIME RULE

Jika request jelas → langsung implementation dalam satu response cycle.
Tidak ada repeated confirmation loop di IMPLEMENTATION MODE.

### SCHEMA CREATION GATE

Setiap DDL baru (tabel/kolom/enum/index) WAJIB:
1. Diklasifikasikan sebagai SAFE PROPOSAL MODE
2. Dijelaskan dampaknya ke user
3. Menunggu konfirmasi eksplisit sebelum implementasi

Kecuali user secara eksplisit memerintahkan langsung ("buat tabel X sekarang").
1. Read the latest checkpoint, existing branch/PR, candidate SHA, and valid PASS evidence.
2. ChatGPT makes the smallest source change that fixes the evidenced issue.
3. Reuse existing local/CI tests and current workers.
4. OpenClaw reviews the exact SHA and runs the required bounded checks; return real logs and exit codes.
5. ChatGPT fixes failures. Avoid repeated clarification and architecture redesign.
6. DEV must PASS before PROD. PROD requires explicit Owner approval for the exact SHA, target, and action.

## Architecture and safety

- Reuse the existing repository, Supabase/PostgreSQL, services, workers, credentials, APIs, and infrastructure when they already meet the requirement.
- Do not add OpenHands, another model/API provider, Ollama, server, worker, bridge, queue, scheduler, database, Vault, signer, or approval layer without a concrete verified blocker and Owner approval.
- Do not weaken existing tenant, data-integrity, authentication, OTP expiry, anti-replay, idempotency, ledger, audit, CI, or release controls.
- Do not add duplicate security layers without a concrete risk and test. **Windows signer is prohibited.** Do not create a replacement signer/key architecture without an evidenced requirement and Owner approval.
- DELL is optional and must not be a runtime dependency.
- Never ask the Owner to paste passwords, API keys, private keys, or database credentials into chat. Use existing scoped credentials and secret paths.
- If blocked, state the exact failing boundary, evidence, and one smallest next action. Do not create a new architecture to work around an unverified assumption.

## Application-specific database boundaries

- AI Task Center uses the existing Supabase PostgreSQL/Drizzle architecture and the schema/migrations defined for that application.
- Sport Center uses its dedicated `sport_center` schema as documented in the Sport Center section below.
- Do not apply Sport Center's schema namespace rule to unrelated AI Task Center tables or invent a new database.

## Session continuity

At the start of a new session, read this constitution, this AGENTS.md, and the latest job checkpoint/PR/commit. Continue the existing task and reuse its IDs. Reuse PASS evidence only when SHA, configuration, environment, and target still match. Never report completion without matching evidence.

---

# Sport Center Jakarta

Web app untuk manajemen dan pemesanan fasilitas olahraga — customer-facing booking portal + full admin portal.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000 / mapped to 8080)
- `pnpm --filter @workspace/sport-center run dev` — run the frontend (Vite dev server)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- DB migrations: `pnpm migrate:dev` — apply to Supabase DEV, `pnpm migrate:prod` — apply to Supabase PROD. Script idempotent, otomatis baseline jika schema sudah ada. Untuk schema baru: `drizzle-kit generate` lalu `pnpm migrate:dev`.
- Required env: `SUPABASE_DATABASE_URL` (prod) / `SUPABASE_DATABASE_URL_DEV` (dev) — Supabase Postgres pooler connection, `SESSION_SECRET` — used for HMAC password hashing

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React + Vite, Wouter router, TanStack Query, shadcn/ui, Recharts, Tailwind CSS
- API: Express 5
- DB: **Supabase PostgreSQL ONLY** + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec at `lib/api-spec/openapi.yaml`)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/sport-center/` — React+Vite customer + admin frontend
- `artifacts/api-server/` — Express 5 REST API server
- `lib/api-spec/openapi.yaml` — Source of truth for all API contracts
- `lib/api-client-react/src/generated/` — Auto-generated hooks (DO NOT edit manually)
- `lib/db/src/schema/` — Drizzle ORM schema files (users, facilities, bookings, payments, promos, schedules, settings)

## Architecture decisions

- Contract-first API: OpenAPI spec → Orval codegen → React Query hooks. All frontend data fetching uses generated hooks from `@workspace/api-client-react`.
- Auth: JWT tokens stored in localStorage under key `sport_center_token`. HMAC-SHA256 password hashing using `SESSION_SECRET` env var.
- No Stripe — payment flow is manual bank transfer with proof URL upload + admin confirmation.
- Admin routes are all under `/admin/*` and protected by `adminMiddleware` on the API. Frontend routes are protected by `AdminLayout` which checks `useGetMe` and redirects on 401.
- Availability endpoint generates hourly slots from facility open/close time and checks against existing bookings + blocked schedules.

## Product

**Customer Portal (/):**
- Homepage with hero, facility highlights, promos, operating hours
- `/facilities` — Browse all facilities with search + category filter
- `/facilities/:id` — Facility detail with date picker, time slot selector, availability check
- `/booking?facilityId=&date=&startTime=&duration=` — Checkout form with customer details
- `/booking/:orderNumber` — Invoice/order detail with payment instructions + WhatsApp button
- `/promos` — Active promos and events with registration form
- `/contact`, `/terms`, `/privacy` — Static info pages

**Admin Portal (/admin):**
- `/admin/login` — Auth page (demo: admin@sportcenter.com / admin123)
- `/admin/dashboard` — Stats cards, charts (booking status pie, revenue line, top facilities bar), recent bookings
- `/admin/bookings` — Full booking list with search, status filter, CSV export, payment confirmation
- `/admin/facilities` — CRUD facilities with image URLs, pricing, hours, active toggle
- `/admin/schedule` — Per-facility daily availability grid, block/unblock time slots
- `/admin/customers` — Customer list with booking history and spending detail
- `/admin/promos` — CRUD promos and events with discount percentages and date ranges
- `/admin/settings` — Edit center info, contact details, operating hours, bank account for transfers

## User preferences

- Default output: code-first. Explanation only if required for debugging or explicitly requested.
- Indonesian language content for demo data and facility names
- Sporty orange-red primary theme (hsl ~16° orange-red)
- Bold font-black headings, shadcn Card/Button/Input/Badge components
- Mobile-responsive layouts on all pages
- Agent berkomunikasi dalam Bahasa Indonesia

## Gotchas

- Password hashing uses HMAC-SHA256 with `SESSION_SECRET`. The hash stored in DB must match HMAC-SHA256(`SESSION_SECRET`, password). After setting `SUPABASE_DATABASE_URL` secret, run: `node -e "const c=require('crypto');console.log(c.createHmac('sha256',process.env.SESSION_SECRET).update('admin123').digest('hex'))"` to get the correct hash, then update the DB.
- Always run `pnpm --filter @workspace/api-spec run codegen` after changing `openapi.yaml`
- Do NOT edit files in `lib/api-client-react/src/generated/` — they are overwritten by codegen
- After updating `routes/index.ts`, the API server needs to rebuild (restart workflow)
- DB is a **shared Supabase** instance — our tables live in a dedicated `sport_center` Postgres schema (via `pgSchema` in `lib/db/src/schema/_schema.ts`), NOT `public` (which holds ~150 tables from other apps). Always define new tables on `scSchema`. Runtime uses transaction pooler (6543); DDL/migrations need session pooler (5432).
- The `Customers` page currently shows only registered users (role=customer), not anonymous bookings. Existing demo bookings are made without a user account, so the customers list may appear empty until actual user registrations occur.

## Pointers

- OpenAPI spec: `lib/api-spec/openapi.yaml`
- DB schema: `lib/db/src/schema/`
- Generated API client: `lib/api-client-react/src/generated/api.ts`
