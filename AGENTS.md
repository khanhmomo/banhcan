# Repository agent instructions

Read docs/PRODUCT_SPEC.md, docs/ARCHITECTURE.md and docs/ACCEPTANCE.md before changing code.

- Maintain strict TypeScript, money in integer cents, business date America/Chicago; server instants UTC.
- Keep order fulfillment, item kitchen readiness, payment events and trip states independent.
- All eligible orders atomically claimed on start; snapshot active trip; new ready orders wait.
- Shared-passcode session checks on all server access. Never log real customer data, addresses, secrets or payment notes. Never include secrets in Git or client bundles.
- Prefer simple, reliable implementation; don't rebuild SGTool complexity. No paid service enablement, deployment, external messaging or real credentials without owner approval.
- Run test/typecheck/build and report results before completion. Add concurrency and E2E tests for all production flows. Do not claim map optimization or realtime unless actually implemented.
- UI must keep customization/food allergy notes visible across all handoffs; no food safety assurances.
- Document assumptions, migrations, env changes, and manual QA. Never use mock data/provider silently in production.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project verification commands

- Install reproducibly with `npm ci` before verification.
- Required local gate: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` (or `npm run validate`).
- Keep `npm audit` at zero high/critical findings before release milestones.
- `npm run capture:screenshots` is a local macOS QA helper using system Microsoft Edge; it is not a substitute for E2E tests.
- Next.js 16 version-matched documentation is bundled at `node_modules/next/dist/docs/`; consult it before using unfamiliar framework APIs.
