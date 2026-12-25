# Bánh căn Cô My

Internal order, kitchen and delivery workflow for a family bánh căn business in Houston. USD, integer cents, America/Chicago business dates. This repository is independent from SGTool.

## Current status: M1.1 simplified shared-passcode architecture

Implemented:

- Next.js App Router + strict TypeScript project structure under `src/`.
- Tailwind CSS v4 design tokens and shadcn/ui-style local primitives.
- Responsive operations shell: desktop sidebar, mobile bottom navigation, large touch targets, URL-driven business-date control.
- **Shared passcode access control**: one family passcode unlocks each device for 30 days through signed, expiring, httpOnly session cookies. No accounts, no roles, no OAuth — every authorized device has full access. Failed attempts are rate-limited (5 failures → 15-minute lockout), and access fails closed when configuration is missing.
- **MongoDB persistence** with server-only connection management, JSON-schema validators, indexes, idempotent migrations and multi-document transactions.
- **Customer management**: search by name/phone, normalized phone numbers, multiple saved addresses, order history, immutable order-level snapshots.
- **Order management**: mobile-fast entry, create/edit/duplicate/cancel, per-portion protein/customization/allergy instructions, independent per-unit kitchen state, delivery/pickup, requested windows, fees/discounts, optimistic concurrency.
- **Payment management**: append-only receipt/refund events, cash/Zelle/Venmo/other, partial payments, refunds tied to the original receipt with selectable refund method and required reasons, server-side overpayment and duplicate prevention through transactions and idempotency keys.
- **Kitchen board**, **delivery queue**, and **daily reports** separating booked sales from actual receipts.
- Audit events record timestamp, action, affected record, changed fields and an optional device label — no individual user identities.
- Integration tests against an isolated in-memory replica set plus a full end-to-end verification script that exercises the real passcode flow.

Not implemented yet: realtime synchronization, delivery trips/route optimization (M3), Google Maps integration, PWA service worker, CSV exports, deployment.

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
npm run test:e2e          # end-to-end verification of the real passcode flow (isolated in-memory DB)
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
```

Open http://localhost:3000. `/` redirects to `/orders`.

**Production**: https://banhcan.ktprod.com — canonical metadata, PWA scope, and deployment configuration target this domain; localhost remains the development environment.

## Environment

Google Maps integration (M3 route optimization): see `docs/GOOGLE_MAPS_SETUP.md` for exact key setup. Optional — the app falls back to a labeled manual sequence without it.

 configuration

Copy `.env.example` to `.env.local` and fill in the values below. **Never commit `.env.local` or paste credentials into chat.**

### Key workflows

- **Order intake**: single free-text "Delivery address" — accepts street addresses, place names, nicknames, and Google Maps links. Saved Address Book locations auto-link on exact alias matches (Vietnamese accent-insensitive); unrecognized names stay unresolved without blocking the order.
- **Address Book** (`/locations`): shared saved locations with aliases, verification status, and archiving. Resolve order locations from the order detail page and optionally save them for reuse.
- **Unresolved locations**: flagged in Orders/Delivery, excluded from future delivery trips until resolved; kitchen and payment are never blocked.

## MongoDB Atlas setup (owner), step by step

1. **Create the cluster**: sign in at https://cloud.mongodb.com → create a project (e.g. `banh-can`) → Build a Database → choose the free **M0** tier → pick a region close to Houston (e.g. `us-east1`/`us-central1`) → name it e.g. `banhcan-cluster` → Create.
2. **Create the database user**: Security → Database Access → Add New Database User → password authentication → choose a username and generate a strong password (save it once — you will not see it again) → under Database User Privileges select **Read and write to any database** (the app manages only its own database, but Atlas roles are not collection-granular on M0) → Add User.
3. **Configure network access**: Security → Network Access → Add IP Address. For local development, add your current IP. For Vercel serverless later, egress IPs are not fixed — either add `0.0.0.0/0` (acceptable for a small internal app when combined with the strong database password and TLS) or use the Atlas–Vercel integration/private networking when available. Do not commit IP addresses anywhere.
4. **Get the connection string**: Database → Connect → Drivers → Node.js → copy the URI, which looks like `mongodb+srv://<username>:<password>@banhcan-cluster.xxxxx.mongodb.net/?retryWrites=true&w=majority`.
5. **Configure `.env.local`**: paste the URI as `MONGODB_URI` with the real password substituted for `<password>`, and set `MONGODB_DB=banh_can_ops`. For a disposable test database use `banh_can_ops_test` instead — never run tests or migrations against a database containing real customer data unless it is the intended production setup.
6. **Initialize**: run `npm run migrate`. Expected output: `MongoDB migration complete for database "banh_can_ops".` The migration is idempotent — safe to re-run; it creates validators, indexes and seeds the two products (Party Tray $60, Individual Portion $15).
7. **Verify**: start the app with `npm run dev`, unlock with the passcode, and create a test customer/order. `GET /api/health` should report `"database": true`. Delete the test records afterwards by canceling the test order or using a separate test database.

### Shared passcode setup (owner)

1. Generate a session signing secret: `openssl rand -base64 32`.
2. Set `SESSION_SECRET` to that value in `.env.local`.
3. Choose a family passcode (minimum 4 characters; longer is better) and set `ACCESS_PASSCODE`.
4. Every family device enters the same passcode once and stays unlocked for 30 days. Changing `ACCESS_PASSCODE` affects new unlocks; changing `SESSION_SECRET` invalidates all existing sessions immediately.

Until both Atlas and access control are configured, the application fails closed: operational pages redirect to the passcode screen and no data is exposed.

### End-to-end verification

`npm run test:e2e` spins up an isolated in-memory database plus the dev server with a throwaway passcode, then exercises the real unlock flow, customer/order creation, payments, kitchen transitions, reporting, session persistence and logout. It never touches real data. CI runs the same script with Playwright chromium.

## Architecture notes

- Server instants are UTC; scheduling dates are `YYYY-MM-DD` in `America/Chicago`.
- Money is integer USD cents throughout the domain.
- Fulfillment state, per-unit kitchen readiness, payment events and trip state remain independent.
- Financial events are specified as append-only; refund/cancel implementation begins in M1.
- Authenticated polling/refetch is the planned initial realtime mechanism; database state remains authoritative.
- Google routing requires an explicit provider abstraction and owner-approved credentials/quota. Manual fallback must be labeled as not optimized.

Read `AGENTS.md`, `DEVIN_START_HERE.md`, and all documents in `docs/` before changing behavior.

## Owner decisions still needed

Final branding/language, private base address, map provider budget/keys, delivery fees, tax/refund policy, payment methods, pickup requirements, delivery windows and approved deployment destination.
