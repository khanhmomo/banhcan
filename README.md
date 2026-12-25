# Bánh Căn Ops

Internal order, kitchen and delivery workflow for a family bánh căn business in Houston. USD, integer cents, America/Chicago business dates. This repository is independent from SGTool.

## Current status: M1 database, authentication, orders and payments

Implemented:

- Next.js App Router + strict TypeScript project structure under `src/`.
- Tailwind CSS v4 design tokens and shadcn/ui-style local primitives.
- Responsive operations shell: desktop sidebar, mobile bottom navigation, large touch targets, URL-driven business-date control.
- **MongoDB persistence** with server-only connection management, JSON-schema validators, indexes, idempotent migrations and multi-document transactions.
- **Google authentication with email allowlist and RBAC** (owner / operator / driver). All operational pages, layouts and server actions fail closed when unauthenticated or unauthorized.
- **Customer management**: search by name/phone, normalized phone numbers, multiple saved addresses, order history, immutable order-level snapshots.
- **Order management**: mobile-fast entry, create/edit/duplicate/cancel, per-portion protein/customization/allergy instructions, independent per-unit kitchen state, delivery/pickup, requested windows, fees/discounts, human-readable order numbers, optimistic concurrency.
- **Payment management**: append-only receipt/refund events, cash/Zelle/Venmo/other, partial payments, owner-only refunds with reasons, server-side overpayment and duplicate-payment prevention through transactions and idempotency keys.
- **Kitchen board** with per-portion state transitions; **delivery queue**; **daily reports** separating booked sales from actual receipts.
- Integration tests against an isolated in-memory replica set plus an authenticated end-to-end verification script using a non-production test sign-in.

Not implemented yet: realtime synchronization, delivery trips/route optimization (M3), Google Maps integration, PWA service worker, CSV exports, deployment. Synthetic fixtures are gone from operational views; do not enter real customer information until Atlas and OAuth are configured.

## Requirements

- Node.js 22.18+ (Node 24 LTS also supported; local development used Node 26.4.0)
- npm 11+

## Commands

```sh
npm ci
npm run typecheck
npm run lint
npm test                  # pure domain + env unit tests
npm run test:integration  # MongoDB service tests on an isolated in-memory replica set
npm run test:e2e          # authenticated end-to-end verification (in-memory DB, test sign-in)
npm run migrate           # idempotent Atlas schema/index/product migration
npm run build
npm run dev
```

Combined local gate:

```sh
npm run validate
```

Other useful commands:

```sh
npm run format
npm run format:check
npm run capture:screenshots  # macOS local QA helper using installed Microsoft Edge
```

Open http://localhost:3000. `/` redirects to `/orders`.

## Environment configuration

Copy `.env.example` to `.env.local` and fill in the values below. **Never commit `.env.local` or paste credentials into chat.**

### MongoDB Atlas setup (owner)

1. Create a free Atlas cluster at https://cloud.mongodb.com (M0 Sandbox is sufficient).
2. Create a database user with a strong password (Database Access → Add New Database User).
3. Network Access → add your current IP (or `0.0.0.0/0` temporarily for Vercel serverless, since Vercel egress IPs vary — prefer tightening with Atlas private networking or the Vercel integration later).
4. Copy the connection string (Drivers → Node.js) and set it as `MONGODB_URI`, replacing `<password>`.
5. Set `MONGODB_DB=banh_can_ops` (use `banh_can_ops_test` for isolated testing).
6. Run `npm run migrate` once to create collections, validators, indexes and seed product pricing. The migration is idempotent.

### Google OAuth setup (owner)

1. Go to https://console.cloud.google.com → create or select a project.
2. APIs & Services → OAuth consent screen → External (or Internal if Workspace) → fill in app name.
3. APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application.
4. Authorized JavaScript origins: `http://localhost:3000` (and your production URL later).
5. Authorized redirect URIs: `http://localhost:3000/api/auth/callback/google` (and `https://<your-domain>/api/auth/callback/google` later).
6. Copy the client ID/secret into `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`.
7. Generate `AUTH_SECRET` with `openssl rand -base64 32`.
8. Configure `ALLOWLISTED_EMAILS` (comma-separated Google emails allowed to sign in) and `AUTH_USER_ROLES` (comma-separated `email:role` or `email:role+role` entries; roles are `owner`, `operator`, `driver`).

Until both Atlas and OAuth are configured, the application fails closed: operational pages redirect to sign-in and no data is exposed.

### Non-production E2E sign-in

`AUTH_TEST_MODE=email:password` enables a credentials test user **only when `NODE_ENV` is not production**. It exists so automated end-to-end verification can run without real Google credentials. Never set it in production. `npm run test:e2e` uses an isolated in-memory database and never touches real data.

## Architecture notes

- Server instants are UTC; scheduling dates are `YYYY-MM-DD` in `America/Chicago`.
- Money is integer USD cents throughout the domain.
- Fulfillment state, per-unit kitchen readiness, payment events and trip state remain independent.
- Financial events are specified as append-only; refund/cancel implementation begins in M1.
- Authenticated polling/refetch is the planned initial realtime mechanism; database state remains authoritative.
- Google routing requires an explicit provider abstraction and owner-approved credentials/quota. Manual fallback must be labeled as not optimized.

Read `AGENTS.md`, `DEVIN_START_HERE.md`, and all documents in `docs/` before changing behavior.

## Owner decisions still needed

Final branding/language, user emails/roles, private base address, map provider budget/keys, delivery fees, tax/refund policy, payment methods, pickup requirements, delivery windows and approved deployment destination.
