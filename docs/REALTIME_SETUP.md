# Real-Time Multi-Device Synchronization

## Architecture

Bánh căn Cô My uses **Ably** (managed pub/sub) for realtime fan-out. Vercel
Functions cannot host persistent WebSocket servers, so a managed service is
the only reliable low-complexity option. Publishing is server-side only, over
Ably's REST interface; browsers subscribe directly to Ably with short-lived
subscribe-only tokens.

```
server action → MongoDB mutation (authoritative) → after() → Ably REST publish
browser      ← Ably realtime subscribe ← /api/realtime-auth (token, subscribe-only)
on event     → targeted router.refresh() — server components re-fetch,
               client state (forms, scroll, dialogs) is preserved
```

Key properties:

- Events are pure revalidation signals (`{ topic, at }` on channel `ops`) —
  they never carry customer or financial payloads. The database remains the
  single source of truth.
- Publishing happens only after successful mutations, inside Next.js `after()`
  so responses stay fast and serverless execution survives until delivery.
- Topic-to-page relevance filtering (`orders`, `customers`, `kitchen`,
  `trips`, `payments`, `settings`, `locations`) prevents refreshing unrelated
  pages; bursts are batched into one refresh per 450 ms.
- Reconnects (including iOS PWA backgrounding) trigger a resync refresh;
  `visibilitychange`/`focus`/`online` resyncs double as the fallback when
  realtime is unconfigured or unavailable.
- Concurrency protection is unchanged: transactions, version checks, ledger
  idempotency, and unique active-trip keys in the database layer are the
  authoritative guards. Realtime never writes data.

## Cost

Ably free tier: **200 concurrent peak connections, 6 million messages/month,
no cost, no credit card required.** Staff scale here is a handful of devices
and a few thousand events/day — comfortably inside the free tier indefinitely.

## Configuration

1. Create a free account at https://ably.com and an app (any region).
2. In the app dashboard → API Keys, copy the **root key** (or create a
   subscribe/publish-capable key). Format: `appId.keyId:secret`.
3. Vercel → Project → Settings → Environment Variables:
   - Name: `ABLY_API_KEY`, value: the key, all environments, **server-only**
     (do not use a `NEXT_PUBLIC_` prefix — the key must never reach browsers).
4. Redeploy. Local development: add the same line to `.env.local`.

Without the variable the application works unchanged, synchronizing on
foreground/focus instead of instantly.

## Security

- `/api/realtime-auth` requires an active session and issues token requests
  limited to `subscribe` on the single `ops` channel, 1-hour TTL, auto-renewed
  by the client through the same endpoint.
- Publishing is impossible from browsers: the capability excludes it, and the
  API key never leaves the server.
