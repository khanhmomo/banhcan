# Bánh Căn Ops

Internal order, kitchen and delivery workflow for a family bánh căn business in Houston. USD, integer cents, America/Chicago business dates. This repository is independent from SGTool.

## Current status: M0 foundation

Implemented:

- Next.js App Router + strict TypeScript project structure under `src/`.
- Tailwind CSS v4 design tokens and shadcn/ui-style local primitives (`Button`, `Card`, `Badge`, `Input`).
- Responsive operations shell: desktop sidebar, mobile bottom navigation, large touch targets, persistent business-date control, safe-area padding.
- Orders / Kitchen / Delivery / Reports pages using **clearly labeled synthetic fixtures** for layout and domain validation only.
- Pure domain invariants for cents, payment idempotency, portion-level kitchen state, instruction revision invalidation, ready derivation, trip sequencing/reordering, return handling, Houston business dates and daily reporting.
- Zod environment-shape validation and a redacted `/api/health` integration-status endpoint.
- Error boundaries, security headers, `.env.example`, secret-oriented ignore rules, package lockfile and GitHub Actions CI.

Not implemented yet: MongoDB, authentication/RBAC, customer data, real mutations, realtime synchronization, Google routing, PWA service worker, production reporting/CSV, deployment. Do not enter real customer information.

## Requirements

- Node.js 22.18+ (Node 24 LTS also supported; local development used Node 26.4.0)
- npm 11+

## Commands

```sh
npm ci
npm run typecheck
npm run lint
npm test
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

Copy `.env.example` to `.env.local` when credentials become necessary. M0 runs without external credentials. Missing integration configuration is represented as unavailable; production integrations must never be silently faked.

Required later:

- `MONGODB_URI`, `MONGODB_DB` — MongoDB Atlas persistence (M1)
- `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `ALLOWLISTED_EMAILS` — Auth.js identity/RBAC (M1)
- `GOOGLE_MAPS_SERVER_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` — routing/geocoding (M3, only after owner approval)

The private base/origin address must be owner-configured through authenticated application settings. Never hardcode or commit it.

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
