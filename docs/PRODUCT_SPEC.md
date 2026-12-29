# Bánh căn Cô My — Product requirements

Version 0.1 · proposed defaults for owner confirmation · USD · America/Chicago

## Goal

One shared source of truth for My (order intake and kitchen) and K (driver/operator), replacing message searches, handwritten lists and payment confusion. First usable release must support a real morning of split delivery trips. Vietnamese-first UI recommended with simple English labels where familiar; confirm with owner. Internal only; no public ordering or payment processing in MVP.

## Roles and navigation

- Owner/admin: all data and settings, audit, reports; invite/revoke access.
- Kitchen/order operator: create/edit orders, customer lookup, preparation and packing, payment recording.
- Driver: ready queue, trip planning, assigned stops, delivery/pickup confirmation, payment collection.
- Role is server-enforced. My and K may both receive owner/operator permissions if approved. No shared passwords.
- Mobile bottom navigation: Orders / Kitchen / Delivery / Reports; desktop sidebar; date picker persists; today shortcut; sticky action buttons. Large tap targets; avoid dense tables on phones. Color AND text for status. Driver interface should be used when parked. No distracting live tracking.

## Order flow

1. Pick fulfillment date in Houston timezone, search customer by normalized name/phone, or add customer. Take a snapshot of name, phone, delivery location and instructions per order to preserve history. The delivery location is one free-text field accepting full or partial street addresses, business/landmark names, personal nicknames, and Google Maps links — no manual splitting into city/state/ZIP. Exact Address Book alias matches auto-link when unambiguous; ambiguous matches are suggestions only. Unrecognized names stay unresolved: they never block ordering, kitchen work, or payment, but the order is flagged and excluded from delivery trips until resolved. Apartment/unit and gate codes are separate optional fields. Pickup does not require a location.
2. Standard menu: Standard ($15 — 6 pairs: 1 chicken-egg-shrimp, 1 chicken-egg-beef, 2 chicken-egg, 2 quail-egg), Tôm Only ($20), Bò Only ($18), Party Tray ($60 — 25 pairs), Bánh flan ($2.50/cái). Quantity controls per product; each line carries optional free-text preparation notes and explicit allergy flags with cross-contact reminder. Bánh flan has a cumulative automatic promotion: every 10 paid flans in the same order earn 2 free flans, calculated across all flan lines and with no maximum. The server snapshots paid, free, and fulfillment quantities; the customer pays only for paid flans. The order form shows Số bánh mua, Bánh tặng, Tổng số bánh, Thành tiền, and a compact green free-flan message. Custom items ("Thêm sản phẩm khác") support a user-entered name, unit price, quantity (default 1), and preparation notes — multiple per order, editable and removable before saving, never added to the permanent menu. Any combination of standard, flan, and custom products in one order; subtotals and totals calculate automatically. Do not make dietary claims; confirm special requests with kitchen.
3. Show subtotal, delivery fee (default zero), optional discount (default zero), total, paid, balance. Prices snapshotted when ordered; store integer USD cents. Store payment events: amount, method, recorded by, receivedAt, note, unique idempotency key. New transactions accept only cash or Zelle; historical Venmo/other records are preserved and render unchanged. Tips are separate payment events (kind tip/tip_reversal): optional, default zero, recordable at delivery completion, at later payment confirmation, or independently afterward; never reduce the order balance, never count as sales revenue, correctable via reversal, idempotent against duplicate submission. Cash/change policy explicit; never store card data. Payment is manually verified/recorded, not automatically assumed from a message.
4. Optional requested delivery window (start/end local time), customer notes, order urgency, pickup/delivery. Validate date, quantities and phone. Street addresses are verified by the geocoding provider (M3) before being routing-ready; ambiguous matches must be surfaced, never silently guessed. Greater Houston is the default geographic context, not a hard restriction.
5. Order number human-readable and unique per business; IDs globally unique. Server timestamps/audit. Edit before assignment; if a packed item is modified, reset affected item to pending, flag change and invalidate ready. Disallow silent edits while assigned; driver notified of exceptions; admin correction audited. Cancel unfulfilled orders with reason; handle refunds separately and do not erase financial history.

## Address Book

Shared saved delivery locations, independent of the customer database: display name, aliases (accent-insensitive Vietnamese matching — "Chợ Tân Bình" = "Cho Tan Binh" = "Chợ TB"), original address text, verified formatted address, Google Maps link, place ID/coordinates when available, optional delivery instructions, timestamps. Locations are searchable, editable, and archivable without affecting historical orders. A newly resolved order location can be saved to the Address Book, and saved locations are selectable during order entry. Open orders may explicitly adopt a corrected saved location; historical orders always keep their original snapshot.

## Kitchen display (KDS)

- Selected date, sort by promised window then arrival/priority. Show per-product physical fulfillment quantities (Standard, Tôm Only, Bò Only, Party Tray, Bánh flan including free promotional units, and custom items under their own names) with preparation notes. Filter Pending / Preparing / Ready / Dispatched.
- Card shows order number, customer, requested time, per-unit quantity/label/notes, and progress. Highly visible customizations and allergy flags. Explicit item transitions pending → prepared → packed. Reopen before assignment with audit. Ready derived only if all physical units packed and order open (not canceled/assigned/delivered).
- Optional printing label layout: order ID, name, individual/tray, exact customization, count, QR internal ID optional. No phone/address on food label. Printing implementation can be browser print in Phase 2.
- When packed, order enters delivery ready queue or pickup list automatically. Real-time update; avoid stale or lost state; backend is source of truth.

## Delivery trip

- Owner configures a private Default Starting Address once in Settings (no hardcoded home address, no per-trip configuration). Routes are one-way origin → … → final stop; changing the default never alters existing trips. Single active trip per driver for MVP. Driver selects eligible Ready delivery orders, default all ready for selected date but editable; pickup never eligible. Show item counts, load checklist, missing address and expected due amounts.
- Preview route from base/current confirmed location → selected stops → base using actual road routing, duration and traffic where supported; show sequence, ETA estimates, map and expected return. Respect delivery windows when practical. Route proposal remains advisory and if windows cannot all be met, warn and let driver reorder/adjust selection. Never claim shortest/optimal if provider or heuristic cannot prove it.
- Confirm start: atomically claim all selected ready orders, create trip and ordered stop snapshots. Use transaction/conditional writes, unique active-trip index and idempotency key. Recheck date, readiness, eligibility, versions after route preview. New ready orders do not join an active trip.
- Delivery is stop-oriented: orders sharing one physical pickup/delivery location form a single stop (verified place ID, then coordinates, then normalized address — never raw string equality), and the driver processes all customers at the stop in any order of arrival. The stop panel shows every customer simultaneously — name, order #, phone with tap-to-call, portions, allergy warnings, notes, total/paid/balance — with three actions per pending order: Hoàn thành (delivered + payment confirmed in full, exactly the remaining balance, no duplicate receipt for prepaid orders), Nhận nhưng chưa thu tiền (delivered with the balance preserved — confirmable later even after the trip ends via the Chưa thu tiền view), and Hẹn lại (deferred: released back to the delivery queue for a future trip with all data preserved — never canceled, never refunded, never silently delivered). Bulk-defer covers customers who never arrive. Delivery and payment states remain independent throughout.
- Return after last stop: trip state returning until K confirms end. End early requires confirmation and reason; release still-deliverable pending units to ready queue (or mark failed/returned for kitchen review if compromised). Delivered units remain delivered; report failed stops. Resume on reload/new session. Trip histories include ordered stops, timestamps, distances estimates, receipts and returned orders; route failures cannot prevent a manual sequence.
- Re-optimize only remaining stops, one-way from the configured origin. Validate provider output permutation; show before applying. Use traffic/road costs where possible. Optimization runs over unique stops — a five-customer pickup point costs one leg, not five.
- Network outage: show stale indicator and last trip snapshot; MVP must not show unconfirmed writes as successful. Phase 2 queue offline operations with client-generated idempotency and conflict reconciliation. Never indiscriminately cache PII or secrets in service worker; sign-out purges local data. No customer data in analytics.

## Dashboard and reporting

- Order-date view: scheduled/booked sales (net of discount, plus fee), fulfilled sales, quantity by product, number of orders, cancellations, outstanding balance of scheduled orders; distinguish from deposited/collected money. Product breakdowns distinguish paid quantity, promotional quantity, and total fulfilled quantity; sales amounts include paid units only.
- Receipt-date view: actual received money by local receipt date and method, refunds, net cash receipts, cash reconciliation; deposits from prior/future scheduled orders remain on actual payment date. Delivered-unpaid across all dates filter. Do not add booked sales and receipts. Display report definition and export CSV (neutralize spreadsheet formula injection).
- Optional trip totals: payments actually logged during trip (not prepaid amount), cash vs electronic, failed stops.
- Store UTC instants, order dates as YYYY-MM-DD in America/Chicago; DST test cases. Never derive scheduling from client clock alone.

## Out of scope / future

Customer website, online checkout, live delivery tracking, accounting integration, inventory, ingredient costs, kitchen printer hardware, automated SMS, offline conflicting writes. Owner confirms taxes/fees, refund policy, safety/handling & delivery policy separately. No production launch until operational requirements and access controls are verified.

## UX acceptance

Three actions to finish standard job: mark prepared, mark packed, confirm delivery/payment. Under pressure, clear large status labels; never bury custom instructions. Date switching never affects an active trip. No real data in fixtures or screenshots. Vietnamese/English choice is configurable once owner confirms.

## Localization

The application is Vietnamese-only for all user-facing surfaces (navigation, actions, statuses, validation, notifications, empty states). Canonical terminology: Đơn hàng (orders), Khách hàng (customers), Bếp (kitchen), Giao hàng (delivery), Doanh thu (reports), Sổ địa chỉ (address book), Bổ sung vị trí (resolve location), Còn phải thu (outstanding balance). Menu product names (Standard, Tôm Only, Bò Only, Party Tray, Bánh flan) stay as named on the menu. Dates display as DD/MM/YYYY; currency remains USD. Proper names, addresses, and user-entered content are never translated.

## Order deletion and data management

- **Xóa đơn hàng** (delete) is separate from **Hủy đơn hàng** (cancel). Deleting moves an order to the trash: it disappears from order lists, kitchen, delivery, customer history, and all reports. Money already collected stays in the books as financial records — deleting is never a refund.
- Orders can be selected individually or in bulk on the Orders page; bulk deletion previews the affected count and amounts (total, collected, outstanding) before confirmation. Orders in an active delivery trip cannot be deleted.
- **Cài đặt → Quản lý dữ liệu** contains: **Thùng rác** for orders (restore individual or multiple — restoration is exact, no duplicated payments; permanent deletion requires typing XÓA VĨNH VIỄN and retains financial records for accounting), **Chuyến giao đã xóa** for delivery trips (restore or permanently delete; orders, deliveries, and payments are never affected), and **Xuất bản sao lưu dữ liệu** (full JSON backup download).
- Any order can be deleted regardless of payment, kitchen, or delivery status. Orders in an active trip are safely removed from the trip as part of deletion — the trip continues with its remaining stops. Trips can be canceled (unfinished orders return to the queue, completed deliveries and payments preserved) or deleted from history independently of their orders.
