import 'server-only';

import { getDb } from '@/server/db/mongo';

/**
 * Data-revision tracking for lightweight smart polling.
 *
 * A single small document in the `sync` collection holds a monotonically
 * increasing counter per topic. Mutations increment their topics after
 * success; devices poll the counters and revalidate only when a topic
 * relevant to the current page moved. MongoDB is the store, so revisions are
 * consistent across independent Vercel Function instances — no in-memory
 * state, no external service.
 *
 * Cost: one tiny document, one `$inc` per mutation, one indexed read per
 * device per polling cycle — negligible at this scale.
 */

export type OpsTopic =
  | 'orders'
  | 'customers'
  | 'kitchen'
  | 'trips'
  | 'payments'
  | 'settings'
  | 'locations';

export const OPS_TOPICS: OpsTopic[] = [
  'orders',
  'customers',
  'kitchen',
  'trips',
  'payments',
  'settings',
  'locations',
];

const SYNC_DOC_ID = 'revisions';

export async function bumpRevisions(topics: OpsTopic[]) {
  if (!topics.length) return;
  try {
    const inc: Record<string, number> = {};
    for (const topic of new Set(topics)) inc[`topics.${topic}`] = 1;
    await (await getDb())
      .collection('sync')
      .updateOne(
        { _id: SYNC_DOC_ID as never },
        { $inc: inc, $set: { updatedAt: new Date() } },
        { upsert: true },
      );
  } catch (error) {
    // A missed bump degrades sync latency until the next mutation — it must
    // never fail the mutation itself.
    console.warn('revision bump failed', (error as Error)?.message);
  }
}

export async function readRevisions(): Promise<Record<OpsTopic, number>> {
  const empty = Object.fromEntries(OPS_TOPICS.map((topic) => [topic, 0])) as Record<
    OpsTopic,
    number
  >;
  try {
    const doc = await (await getDb())
      .collection('sync')
      .findOne({ _id: SYNC_DOC_ID as never });
    const topics = (doc as { topics?: Record<string, number> } | null)?.topics ?? {};
    for (const topic of OPS_TOPICS) empty[topic] = topics[topic] ?? 0;
  } catch {
    // Read failure surfaces as zeros; clients treat it as no change.
  }
  return empty;
}
