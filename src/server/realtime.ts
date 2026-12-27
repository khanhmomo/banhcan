import 'server-only';

import Ably from 'ably';

/**
 * Server-side realtime publisher. Events are intentionally minimal — a topic
 * plus optional entity identifiers — and never carry customer or financial
 * payloads. Clients use them strictly as revalidation signals; the database
 * remains the authoritative source of truth.
 *
 * Publishing is fire-and-forget by design: a realtime outage must never fail
 * or delay an operational mutation. When ABLY_API_KEY is not configured the
 * publisher silently no-ops and clients fall back to foreground resync.
 */

export type OpsTopic =
  | 'orders'
  | 'customers'
  | 'kitchen'
  | 'trips'
  | 'payments'
  | 'settings'
  | 'locations';

export const OPS_CHANNEL = 'ops';

let rest: InstanceType<typeof Ably.Rest> | null | undefined;

function client() {
  if (rest !== undefined) return rest;
  const key = process.env.ABLY_API_KEY;
  rest = key ? new Ably.Rest({ key, queryTime: false }) : null;
  return rest;
}

export function realtimeConfigured() {
  return Boolean(process.env.ABLY_API_KEY);
}

export async function publishOpsEvent(
  topic: OpsTopic,
  detail: { businessDate?: string; entityId?: string } = {},
) {
  const instance = client();
  if (!instance) return;
  try {
    await instance.channels.get(OPS_CHANNEL).publish('ops', {
      topic,
      ...detail,
      at: Date.now(),
    });
  } catch (error) {
    // Realtime delivery is best-effort — never surface to the mutation path.
    console.warn('realtime publish failed', (error as Error)?.message);
  }
}
