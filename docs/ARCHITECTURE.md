# Engineering design

## Baseline

Next.js App Router, TypeScript strict, responsive UI (Tailwind/shadcn optional), MongoDB Atlas, shared-passcode access control (no accounts/OAuth — family-internal single-user-class app), Vercel. Pin versions and lockfile; do not upgrade silently. Use stable supported versions and run security audit before release. The starter is intentionally a local-only Next UI and pure domain model, not an app with persistence or integrations.

Use server-only repositories/services for writes; authorize every route handler/server action and validate payloads using Zod or equivalent. Access control is one shared passcode per deployment: server-side validation, HMAC-signed expiring httpOnly session cookies, passcode attempt rate limiting, and a device label recorded for audit. Every unlocked device has full operational access; there are no roles or individual accounts. Fail closed when SESSION_SECRET/ACCESS_PASSCODE are missing. No unauthenticated endpoints exposing orders. Protect state-changing actions and limit abuse. Redact phone, addresses, access codes, passcodes, secret keys, and payment info in logs. Server map key never bundled; restrict browser key by referrer and API.

## Collections (logical contract, translate to Mongo validators)

- customers: _id, displayName, phoneE164, names/searchNormalized, savedAddresses[{id,label,address fields,placeId,lat,lng,notes}], timestamps; phone search indexed (not assume one number per household)
- locations (shared Address Book, independent of customers): _id, displayName, aliases[], normalizedNames[] (accent-insensitive, Vietnamese đ handled), originalText, formattedAddress/googleMapsUrl/placeId/lat/lng when known, verification unverified|manual|verified, deliveryInstructions, archivedAt (archiving never affects historical orders), version, timestamps. Exact normalized alias matches auto-link when unambiguous; duplicate aliases across active locations are rejected; fuzzy matches are suggestions requiring confirmation.
- products: sku unique, name, defaultPriceCents, active; initial TRAY 6000, INDIVIDUAL 1500
- orders: _id, unique orderNumber, businessDate, customerId, customerSnapshot, fulfillment, locationSnapshot{text (original user input preserved), locationId nullable, resolution saved|link|street|unresolved, formattedAddress/googleMapsUrl/placeId/lat/lng when known, verified, unit, resolvedAt}, legacy addressSnapshot (pre-location-migration only), requestedWindow{startUtc,endUtc}, items[{_id,productSku,productName,unitPriceCents,proteinOption,note,allergyFlag,kitchenState,preparedAt/by,packedAt/by}], feeCents, discountCents, currency USD, state open|assigned|delivered|picked_up|canceled, tripId, version, createdAt/by, updatedAt, fulfilledAt, cancellationReason, deletedAt/deletedBy (recoverable soft deletion — excluded from every operational list, queue, and report; payment events and audit history always preserved), isTest (explicit test classification, never auto-assigned; excluded from business reports by default)
- paymentEvents: _id, unique idempotencyKey, orderId, tripId nullable, kind receipt|refund, cents positive, method, receivedAt, recordedBy, reversesId (refund), confirmation note. Financial events append-only. Validate payment balance in transaction; cap refund to refundable receipts. Snapshotted totals may be cached but recompute/validate. Reports must include refunds; starter only supports receipt events.
- trips: _id, driverId, businessDate, status planning|active|returning|closed, activeKey (partial unique by driver for active/returning), originSnapshot, destinationSnapshot, stops[{_id,orderId,sequence,status pending|delivered|skipped|returned, address/recipient snapshot, ETA, confirmedAt, failureReason}], routeMetadata{provider,generatedAt,estimateDistanceMeters,estimateDurationSeconds,manualOverride}, startedAt/endedAt, version
- auditEvents: _id, actor (optional device label, no user identity), action, entityType/id, timestamp, selected changed fields (redact PII), requestId
- rateLimits: _id (hashed client key), count, windowStart — passcode attempt throttling
- settings: owner-editable base, timezone, locale, default prices, fees, delivery windows; audit updates.

Index date+state, customerId, tripId, payments(orderId,receivedAt), payments(receivedAt,method), trips(driverId,status), normalized customer lookup and unique ID/idempotency. Use Mongo transactions on supported replica set; do not fake transactional behavior across writes. Use conditional version writes, conflict response 409, UI refresh/retry. IDs never trust from client without authorization. Ensure money invariants against concurrent payment requests. Use server timestamps. Refunds and cancellations auditable by device label.

## API contract (suggested; server actions acceptable)

- GET /api/orders?date=YYYY-MM-DD&state=...; POST /api/orders; PATCH /api/orders/:id with expectedVersion
- POST /api/orders/:id/items/:itemId/kitchen { nextState, expectedVersion, idempotencyKey }
- POST /api/orders/:id/payments { amountCents, method, receivedAt?, idempotencyKey }; POST /api/payments/:id/refunds (reason required, refund method selectable, tied to original receipt via reversesId)
- GET /api/customers?q=...; POST/PATCH customer; validate and rate-limit address lookup
- POST /api/trips/preview { businessDate, orderIds, startLocation? }; response route proposal and versions; no claims until confirm. Only verified, routable destinations (isRoutable — verified snapshot with coordinates, place ID, or formatted address) are eligible; fully packed orders with unresolved locations stay visible in the delivery queue with an Address Required warning and never block other orders from starting a trip
- POST /api/trips/start { proposal or orderIds, orderedIds, expectedVersions, idempotencyKey }; claim atomically, verify permutation and eligibility
- GET /api/trips/current; POST /api/trips/:id/stops/:stopId/complete { payment optional, unpaidReason optional, confirmation, expectedVersion, idempotencyKey }; skip/return/reorder/end actions with reason and version; end refuses unresolved pending stops unless explicit resolution
- GET /api/reports/daily?date=...; CSV export behind the shared passcode.
  Return typed error code and safe message (400 validation, 401 unauthenticated, 404, 409 conflict, 429 rate-limited, 503 provider). UI handles errors and loading.

## Location resolution

Order intake uses one free-text "Delivery address" field — full street addresses, partial addresses, business/landmark names, personal nicknames, and Google Maps links are all acceptable. Resolution priority: (1) exact normalized Address Book match, auto-linked only when unambiguous; (2) valid Google Maps link — validated against Google host allowlist, coordinates/place IDs extracted when present, shortened links (maps.app.goo.gl, goo.gl) flagged for manual confirmation rather than fetched blindly; (3) street-address heuristic — accepted but unverified until the M3 geocoding provider confirms it; (4) otherwise an unresolved name that never blocks order creation, kitchen preparation, or payment. Unresolved orders are flagged in Orders/Delivery and excluded from delivery trips until resolved via the order detail "Resolve location" action (paste a Maps link, confirm manually, optionally save to the Address Book). Orders carry an immutable locationSnapshot — Address Book edits never mutate historical orders; open orders may explicitly adopt an updated saved location. Location resolution state is independent of kitchen, payment, and fulfillment state. Legacy structured customer addresses migrate into the Address Book via scripts/migrate-locations.ts (idempotent, non-destructive). Greater Houston, Texas is the default geographic context for M3 geocoding, not a hard restriction.

## Order deletion and data management

Order deletion is recoverable soft deletion, strictly separate from cancellation. `deletedAt`/`deletedBy` on the order removes it from order lists, kitchen and delivery queues, customer history, and every report; payment events and audit history are never modified, so restoration is exact — no duplication is possible because nothing was ever removed. Deleting an order never records or implies a financial refund. Reports derive all values live from underlying orders and payment events, so deletion/restoration recalculates everything automatically — including receipts recorded on dates different from the order date, which are joined against their order's eligibility at report time. Orders assigned to a delivery trip (state assigned or tripId set) can never be deleted; bulk deletion previews affected counts and financial amounts before confirmation. Permanent deletion is only possible from the trash, requires a typed confirmation, removes only the order document, and intentionally orphans payment events (retained for legitimate accounting) so they can never re-enter reports. All mutations (payment, kitchen, edit, location resolution) reject deleted orders. Test-order classification (`isTest`) is explicit-only, bulk-assignable, excluded from reports unless explicitly included via the reports toggle, and cleanable in bulk through Settings → Quản lý dữ liệu (moves test orders to the trash; never touches real orders). The same section provides the trash (restore individual/bulk, permanent delete) and a full JSON backup export covering every collection including financial and audit history. There is deliberately no one-click database reset.

## Routing provider abstraction

RoutingProvider.optimize({origin, destination, stops:[{orderId, coordinates, optionalWindow}], departureTime}) → {orderedIds, estimateDurationSeconds, estimateDistanceMeters, legs, warnings, provider, generatedAt}. Investigate Google Routes waypoint optimization and, if needed for true time-window constraints, appropriate route optimization service. Verify current API capability, maximum stops, SKU billing, restrictions and storage terms with official docs before implementing. Set budgets/quotas before enabling paid APIs. Use deterministic fake provider in tests and label manual fallback as not optimized. No external route requests in tests. Preview first then start transaction; network/provider calls outside DB transaction. Keep secrets server-side.

## Realtime and freshness

Start with authenticated polling (e.g. 5–10s foreground + refetch on focus/write) and clear last-sync status; reliable and low complexity. Upgrade to Ably/Pusher using authenticated channels and invalidation-only messages if latency requires it. Database remains authoritative. Disallow duplicate trip/receipt/order creation from double tap or retry.

## PWA

Installable manifest/icons, standalone display, home-screen instructions for iOS, safe-area handling, mobile touch and desktop kitchen display. Use HTTPS. Add service worker with explicit cache allowlist of static assets, never cache authenticated API/HTML by default. MVP online-only mutations with error/last-sync feedback. Persist active trip on server. Phase 2 offline privacy/security review and outbox.

## Environments

Local/test/staging/prod separation; no production customers in staging. .env.example placeholders only. Database least privilege, backups and restore drill; rotate secrets. Deploy preview to staging and manually QA phone + tablet. Owner approve before enabling real billing or production credentials. No Git push or deploy without authorized destination. Observability: health endpoint, structured redacted events, request IDs, error monitoring; no unnecessary enterprise dashboards.

## Localization

The user-facing application is Vietnamese-only (`html lang="vi"`); there is no language switcher.

- **Central strings**: `src/lib/vi.ts` is the single source of Vietnamese interface copy, organized by surface (nav, orders, orderForm, orderDetail, kitchen, delivery, reports, customers, locationsPage, location resolution, auth). New UI surfaces must add strings there rather than hard-coding copy.
- **Enum → label maps**: `src/lib/labels.ts` exposes `PROTEIN_LABELS`, `METHOD_LABELS`, `STATE_LABELS`, `KITCHEN_LABELS` plus `formatPhone`/`formatTime`/`formatDateTime`/`formatBusinessDate` (DD/MM/YYYY display). Database enums and identifiers remain English; translation happens only at presentation.
- **Error translation**: `src/lib/error-vi.ts` maps server error messages (service errors, Zod messages) to Vietnamese at the presentation layer. All server actions funnel through `toErrorResult`, which applies the translation before returning errors to the client.
- **Regional formats preserved**: USD currency, America/Chicago business timezone, US phone/address formats, and Zelle/Venmo names are unchanged. Calendar dates render DD/MM/YYYY; business-date logic stays ISO internally.
- **Product names**: seeded product names are Vietnamese (`Khay lớn`, `Phần nhỏ`) and snapshot into orders; historical order snapshots are never rewritten.
- Source identifiers, API contracts, database fields/enums, and technical docs remain English. User-entered content (names, addresses, instructions) is never translated.
