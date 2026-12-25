# Devin implementation brief

You are the lead engineer implementing Bánh Căn Ops for a small family business in Houston. Owner K uses a phone to deliver; My takes orders and works in the kitchen. The starter is a local demonstration and tested pure domain logic, not a production system. Build a secure, deployable MVP from it.

Read AGENTS.md and all three docs before coding. Inspect repository and existing logic; verify versions with official docs, pin supported dependencies and commit the lockfile. Report implementation plan and assumptions first; then execute in incremental milestones. Do not pause for trivial decisions. Ask K only for blocking choices; continue local test work while waiting.

## Implementation milestones

**M0 — Foundation**: install, lint/typecheck/test/build, CI, project structure, responsive shell, error handling, .env validation. Decide simple UI system and test tools. Preserve starter domain tests and expand as needed. No real secrets.
**M1 — Data + identity + order intake**: Mongo models/indexes/migrations, auth and server RBAC; customer lookup and address form; per-portion customization, price snapshot, date selection, delivery/pickup; append-only payment receipts/refunds and audit. Integration tests with isolated test database and concurrent payment cases.
**M2 — Kitchen**: KDS overview and per-unit prepared/packed states, automatic ready queue, change alert and invalidation, pickup workflow, authenticated polling/refetch for shared real-time experience. No advanced websocket setup unless needed. Ensure phone/tablet kitchen UI.
**M3 — Delivery**: implement provider abstraction and fake/manual routing tests; Google routing integration only after K supplies approved keys/budget. Preview route returning to private configured base, respect windows or warn; validate sequence and atomically claim selected orders; persistent current trip, stop's contact and exact items, navigation handoff, confirmed payment/unpaid reason, skip/reorder, return/end and trip history. Test race conditions, retries and interruption. No auto-add mid-trip.
**M4 — Reports + PWA**: booked/fulfilled/receipt-date reporting, outstanding payments, sales counts, safe CSV, PWA manifest/icons and install workflow, safe cache boundaries, mobile Safari QA, audit and privacy checks.
**M5 — Release candidate**: execute acceptance matrix, owner walkthrough, staging deployment only with approved destination, verify backup/access/secret setup, README and deployment checklist. Production activation requires owner review.

## Non-negotiable examples

- $60 tray, $15 individual. Two trays with different protein options are two independently trackable portions.
- Two of three orders may go out now; next completed orders must wait for next trip.
- Delivery confirmation never automatically becomes paid. $0 due only when actual recorded receipts match total, net of refunds; zero-total order is coherent.
- Payment collected today for tomorrow's order is today's receipt but tomorrow's booked order.
- Route optimization errors must not strand K; allow explicitly labeled manual route with full order information.
- All records API-authorized. No fake authentication or exposing customer info. No payment provider/billing enabled without consent.

## Working agreement

Ship by milestones with small reviewable diffs. For each milestone, provide: implemented features; data model/route changes; tests and command results; screenshots/manual QA where relevant; remaining issues and required owner decisions. Use a status such as READY_FOR_MANUAL_REVIEW only if gates actually passed. Do not push to an unspecified repository or deploy to production. Keep SGTool entirely separate.
