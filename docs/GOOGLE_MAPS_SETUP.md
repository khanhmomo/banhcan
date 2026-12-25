# Google Maps Platform setup — Bánh căn Cô My

Exact steps to enable real road-based route optimization. Until these keys exist,
the app uses the explicitly labeled manual sequence fallback — trips work fully,
just without optimization, distances, or the interactive map.

## 1. Create the project and keys

1. Go to https://console.cloud.google.com/ and create (or select) a project, e.g. `banhcan-ops`.
2. Enable billing on the project (required even though usage will almost certainly stay inside the free tier).
3. Under **APIs & Services → Library**, enable all three:
   - **Routes API** — server-side route optimization (`computeRoutes`).
   - **Maps JavaScript API** — the interactive preview map in the browser.
   - **Geocoding API** — verifies street addresses so they become routing-ready.
     Direct link: https://console.cloud.google.com/apis/library/geocoding-backend.googleapis.com
4. Under **APIs & Services → Credentials**, create **two** API keys:
   - `banhcan-server` — used only by the backend.
   - `banhcan-browser` — used only by the preview map in the browser.

## 2. Restrict the keys (important)

**Server key** (`banhcan-server`):
- Application restrictions: **None** (Vercel/serverless IPs are dynamic), or IP-restrict if you have a fixed egress IP.
- API restrictions: **Restrict key** → select **Routes API** and **Geocoding API**.

**Browser key** (`banhcan-browser`):
- Application restrictions: **HTTP referrers** → add:
  - `https://banhcan.ktprod.com/*`
  - `http://localhost:3000/*` (development)
- API restrictions: **Restrict key** → select only **Maps JavaScript API**.

This key is embedded in the page by design — referrer restriction is what protects it.

## 3. Set environment variables

In Vercel project settings (and `.env.local` for development):

```
GOOGLE_MAPS_SERVER_KEY=<banhcan-server key>
NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY=<banhcan-browser key>
```

Redeploy after adding. No code changes are needed — the app detects the keys
and switches providers automatically. `ROUTING_PROVIDER` does not need to be
set; leave it unset in production.

## 4. Recommended budget protection

Under **Billing → Budgets & alerts**, create a small budget (e.g. $10/month)
with email alerts at 50%/90%/100%. Optionally set a per-day quota cap on the
Routes API under **APIs & Services → Routes API → Quotas**.

## 5. Expected cost for this family business

Pricing (as of the M3 implementation research — verify current rates):

- Route optimization uses `computeRoutes` with `optimizeWaypointOrder: true`,
  billed as the **Advanced SKU ≈ $15 per 1,000 requests** above the free tier,
  with a free monthly allotment per SKU (thousands of events).
- Each "Lên lộ trình" preview or recalculation is **one** request; reoptimizing
  mid-trip is one more. A heavy day might use 5–10 requests.
- Even at 10 requests/day × 30 days = 300 requests/month — far below any paid
  threshold. Realistic cost: **$0/month** for a family business.
- The Maps JavaScript API map loads have a large free monthly allotment
  (thousands of loads); a few loads per day will never approach it.

Waypoints: up to 25 intermediate stops per request — far above a family's
daily delivery count. Requests with more than 10 intermediate waypoints are
billed at a higher tier, which is irrelevant at this volume.

## 6. Verifying the integration

After redeploying with keys:

1. Plan a trip from the delivery page — the preview should show real road
   distances, durations, ETAs, and the interactive Google Map.
2. The "Đã tối ưu theo đường thật" label appears when optimization succeeds.
3. If anything is wrong (bad key, missing API, quota), the app falls back to
   the manual sequence with a Vietnamese explanation — never a hard failure.
