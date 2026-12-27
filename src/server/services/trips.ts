import 'server-only';

import { itemQuantity, summarizeItemLines } from '@/lib/menu';

import { ObjectId, type ClientSession, type Db } from 'mongodb';

import { z } from 'zod';

import type { Session } from '@/server/session';
import { getDb, getMongoClientPromise } from '@/server/db/mongo';
import type {
  CounterDocument,
  DeliveryOriginSetting,
  OrderDocument,
  PaymentEventDocument,
  TripDocument,
  TripStop,
  TripStopOrder,
} from '@/server/db/types';
import { getRoutingProvider } from '@/server/routing';
import type { OptimizeResult, RoutablePoint } from '@/server/routing/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { isRoutable } from '@/server/services/locations';
import { normalizeLocationName } from '@/lib/location-text';
import {
  insertPaymentWithLedgerLock,
  netPaymentCents,
  orderTotalCents,
} from '@/server/services/payments';
import { getDeliveryOrigin } from '@/server/services/settings';
import { objectIdSchema } from '@/server/services/validation';
import { chicagoTimeHHmm } from '@/server/services/time';

/** Estimated time spent at each delivery stop, for ETA calculations. */
const SERVICE_SECONDS_PER_STOP = 300;

function tripsCollection(db: Db) {
  return db.collection<TripDocument>('trips');
}

function ordersCollection(db: Db) {
  return db.collection<OrderDocument>('orders');
}

// ---------------------------------------------------------------------------
// Location grouping identity
// ---------------------------------------------------------------------------

/**
 * Stable identity of a physical delivery location, used to group orders
 * into shared stops. Never raw string equality alone: a verified Place ID
 * is the strongest identity, then coordinates (~11m precision), then the
 * normalized formatted address, then the normalized original text. This
 * ordering prefers over-splitting over incorrectly merging distinct
 * locations.
 */
export function locationKeyFor(snapshot: {
  text: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  formattedAddress?: string;
}): string {
  if (snapshot.placeId) return `pid:${snapshot.placeId}`;
  if (snapshot.lat !== undefined && snapshot.lng !== undefined) {
    return `geo:${snapshot.lat.toFixed(4)},${snapshot.lng.toFixed(4)}`;
  }
  if (snapshot.formattedAddress) {
    return `fa:${normalizeLocationName(snapshot.formattedAddress)}`;
  }
  return `txt:${normalizeLocationName(snapshot.text)}`;
}

// ---------------------------------------------------------------------------
// Eligibility
// ---------------------------------------------------------------------------

/** True when an order may join an optimized delivery trip. */
export function tripEligible(order: OrderDocument): boolean {
  if (order.deletedAt) return false;
  if (order.state !== 'open') return false;
  if (order.tripId) return false;
  if (order.fulfillment !== 'delivery') return false;
  if (order.deliveryReturn) return false; // needs kitchen review after a return
  if (!order.items.length) return false;
  if (!order.items.every((item) => item.kitchenState === 'packed')) return false;
  return isRoutable(order.locationSnapshot);
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

const planInputSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  orderIds: z.array(objectIdSchema).min(1).max(25),
  manualOrder: z.array(objectIdSchema).max(25).optional(),
});

export type TripProposalOrder = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  unit?: string;
  deliveryInstructions: string;
  lines: Array<{ name: string; quantity: number }>;
  unitCount: number;
  allergyNotes: string[];
  customNotes: string[];
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  windowStart?: string;
  windowEnd?: string;
  windowWarning?: string;
};

export type TripProposalStop = {
  locationKey: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  lat?: number;
  lng?: number;
  orders: TripProposalOrder[];
  legDistanceMeters?: number | null;
  legDurationSeconds?: number | null;
  etaLocal?: string;
};

export type TripProposal = {
  businessDate: string;
  origin: {
    text: string;
    formattedAddress?: string;
    lat?: number;
    lng?: number;
    placeId?: string;
    googleMapsUrl?: string;
  };
  stops: TripProposalStop[];
  /** Flattened order ids in visit order — grouped contiguously by stop. */
  orderedIds: string[];
  totalDistanceMeters: number | null;
  totalDurationSeconds: number | null;
  polyline?: string;
  provider: string;
  optimized: boolean;
  manualSequence: boolean;
  warnings: string[];
  totals: {
    stopCount: number;
    orderCount: number;
    lines: Array<{ name: string; quantity: number }>;
    collectedCents: number;
    outstandingCents: number;
  };
  generatedAt: string;
};

function mergeLines(lines: Array<{ name: string; quantity: number }>) {
  const map = new Map<string, number>();
  for (const line of lines) map.set(line.name, (map.get(line.name) ?? 0) + line.quantity);
  return [...map.entries()].map(([name, quantity]) => ({ name, quantity }));
}

function toPoint(snapshot: {
  text?: string;
  formattedAddress?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
}): RoutablePoint {
  return {
    lat: snapshot.lat,
    lng: snapshot.lng,
    placeId: snapshot.placeId,
    address: snapshot.formattedAddress ?? snapshot.text,
  };
}

async function loadProposalOrders(db: Db, orderIds: string[]) {
  const unique = [...new Set(orderIds)];
  const orders = await ordersCollection(db)
    .find({ _id: { $in: unique.map((id) => new ObjectId(id)) } })
    .toArray();
  for (const order of orders) {
    if (!tripEligible(order)) {
      throw conflict(`Order ${order.orderNumber} is not eligible for a delivery trip`);
    }
  }
  if (orders.length !== unique.length) throw conflict('Some orders are missing');
  return orders;
}

async function loadPaymentsMap(db: Db, orders: OrderDocument[]) {
  const events = await db
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ orderId: { $in: orders.map((order) => order._id) } })
    .toArray();
  const map = new Map<string, number>();
  for (const order of orders) map.set(order._id.toString(), 0);
  for (const event of events) {
    const key = event.orderId.toString();
    if (event.kind === 'tip' || event.kind === 'tip_reversal') continue;
    map.set(key, (map.get(key) ?? 0) + (event.kind === 'receipt' ? event.cents : -event.cents));
  }
  return map;
}

/** Group orders into unique physical stops, preserving first-appearance
 * order of the input sequence. */
function groupOrdersIntoStops(orders: OrderDocument[]): Map<string, OrderDocument[]> {
  const groups = new Map<string, OrderDocument[]>();
  for (const order of orders) {
    const key = locationKeyFor(order.locationSnapshot!);
    const group = groups.get(key) ?? [];
    group.push(order);
    groups.set(key, group);
  }
  return groups;
}

function buildProposal(
  orders: OrderDocument[],
  paidByOrder: Map<string, number>,
  result: OptimizeResult,
  origin: TripProposal['origin'],
  input: { businessDate: string; manualSequence: boolean },
): TripProposal {
  const byId = new Map(orders.map((order) => [order._id.toString(), order]));
  const now = new Date();
  let elapsed = 0;

  // orderedKeys are location keys — one per unique stop.
  const stops: TripProposalStop[] = result.orderedKeys.map((locationKey) => {
    const leg = result.legs.find((candidate) => candidate.arriveStopKey === locationKey);
    if (leg?.durationSeconds != null) elapsed += leg.durationSeconds;
    const eta = leg?.durationSeconds != null ? new Date(now.getTime() + elapsed * 1000) : null;
    if (leg?.durationSeconds != null) elapsed += SERVICE_SECONDS_PER_STOP;

    const groupedIds = locationKey.split('::');
    const first = byId.get(groupedIds[0]!)!;
    const location = first.locationSnapshot!;

    const proposalOrders: TripProposalOrder[] = groupedIds.map((orderId) => {
      const order = byId.get(orderId)!;
      const paid = paidByOrder.get(orderId) ?? 0;
      const total = orderTotalCents(order);
      let windowWarning: string | undefined;
      if (eta && order.requestedWindow?.endLocal) {
        const [hours, minutes] = order.requestedWindow.endLocal.split(':').map(Number);
        const endMinutes = hours * 60 + minutes;
        const [etaHours, etaMins] = chicagoTimeHHmm(eta).split(':').map(Number);
        const etaMinutes = etaHours * 60 + etaMins;
        if (etaMinutes > endMinutes + 15) {
          windowWarning = `Dự kiến đến trễ hơn khung giờ khách hẹn (${order.requestedWindow.startLocal}–${order.requestedWindow.endLocal})`;
        }
      }
      return {
        orderId,
        orderNumber: order.orderNumber,
        customerName: order.customerSnapshot.displayName,
        customerPhone: order.customerSnapshot.phoneE164,
        unit: order.locationSnapshot!.unit,
        deliveryInstructions: order.deliveryInstructions,
        lines: summarizeItemLines(order.items),
        unitCount: order.items.reduce((sum, item) => sum + itemQuantity(item), 0),
        allergyNotes: order.items
          .filter((item) => item.allergyFlag)
          .map((item) => item.note || item.productName),
        customNotes: order.items
          .filter((item) => item.note && !item.allergyFlag)
          .map((item) => `${item.productName}: ${item.note}`),
        totalCents: total,
        paidCents: paid,
        balanceCents: total - paid,
        windowStart: order.requestedWindow?.startLocal,
        windowEnd: order.requestedWindow?.endLocal,
        windowWarning,
      };
    });

    return {
      locationKey: locationKeyFor(location),
      addressText: location.text,
      formattedAddress: location.formattedAddress,
      googleMapsUrl: location.googleMapsUrl,
      lat: location.lat,
      lng: location.lng,
      orders: proposalOrders,
      legDistanceMeters: leg?.distanceMeters,
      legDurationSeconds: leg?.durationSeconds,
      etaLocal: eta ? chicagoTimeHHmm(eta) : undefined,
    };
  });

  const warnings: string[] = [...result.warnings];
  const allOrders = stops.flatMap((stop) => stop.orders);
  const windowed = allOrders.filter((order) => order.windowWarning);
  if (windowed.length > 0) {
    warnings.push(
      `Cảnh báo khung giờ: ${windowed.map((order) => order.customerName).join(', ')} có thể đến trễ hơn giờ khách hẹn.`,
    );
  }
  // Conflicting windows across different stops at the same time.
  const timedEntries = stops
    .filter((stop) => stop.orders.some((order) => order.windowStart && order.windowEnd))
    .map((stop) => ({
      addressText: stop.addressText,
      names: stop.orders
        .filter((order) => order.windowStart && order.windowEnd)
        .map((order) => order.customerName)
        .join(', '),
      windowStart: stop.orders.find((order) => order.windowStart)?.windowStart,
      windowEnd: stop.orders.find((order) => order.windowEnd)?.windowEnd,
    }));
  for (let a = 0; a < timedEntries.length; a += 1) {
    for (let b = a + 1; b < timedEntries.length; b += 1) {
      const first = timedEntries[a]!;
      const second = timedEntries[b]!;
      if (
        first.windowStart === second.windowStart &&
        first.windowEnd === second.windowEnd &&
        first.addressText !== second.addressText
      ) {
        warnings.push(
          `${first.names} và ${second.names} hẹn cùng khung giờ ${first.windowStart}–${first.windowEnd} — không thể đến cả hai cùng lúc.`,
        );
      }
    }
  }

  const totals = {
    stopCount: stops.length,
    orderCount: allOrders.length,
    lines: mergeLines(allOrders.flatMap((order) => order.lines)),
    collectedCents: allOrders.reduce((sum, order) => sum + order.paidCents, 0),
    outstandingCents: allOrders.reduce((sum, order) => sum + Math.max(order.balanceCents, 0), 0),
  };

  return {
    businessDate: input.businessDate,
    origin,
    stops,
    orderedIds: stops.flatMap((stop) => stop.orders.map((order) => order.orderId)),
    totalDistanceMeters: result.totalDistanceMeters,
    totalDurationSeconds: result.totalDurationSeconds,
    polyline: result.polyline,
    provider: result.provider,
    optimized: result.optimized,
    manualSequence: input.manualSequence,
    warnings,
    totals,
    generatedAt: result.generatedAt.toISOString(),
  };
}

/**
 * Load the configured Default Starting Address and guarantee it is routable.
 * Legacy configurations saved before geocoding verification (or while the
 * provider was unreachable) may lack coordinates — one self-healing
 * re-resolution is attempted and persisted. Hard validation errors
 * otherwise: routing must never silently fall back to anything else.
 */
async function requireRoutableOrigin(db: Db): Promise<TripProposal['origin']> {
  const configured = await getDeliveryOrigin();
  if (!configured) {
    throw new ServiceError(
      'Delivery origin is not configured. Set Điểm xuất phát in Settings first.',
      'validation',
    );
  }
  const routable = Boolean(
    (configured.lat !== undefined && configured.lng !== undefined) ||
      configured.placeId ||
      configured.formattedAddress,
  );
  if (routable) {
    return {
      text: configured.text,
      formattedAddress: configured.formattedAddress,
      lat: configured.lat,
      lng: configured.lng,
      placeId: configured.placeId,
      googleMapsUrl: configured.googleMapsUrl,
    };
  }

  // Self-heal: re-run the resolution pipeline — geocoding may succeed now.
  const { resolveLocationText } = await import('@/server/services/locations');
  const { snapshot } = await resolveLocationText(db, configured.text);
  const healed = Boolean(
    (snapshot.lat !== undefined && snapshot.lng !== undefined) ||
      snapshot.placeId ||
      snapshot.formattedAddress,
  );
  if (!healed) {
    throw new ServiceError(
      'Điểm xuất phát chưa xác minh được vị trí. Vào Cài đặt và lưu lại bằng địa chỉ đầy đủ hoặc link Google Maps.',
      'validation',
    );
  }
  await db
    .collection<DeliveryOriginSetting>('settings')
    .updateOne(
      { _id: 'deliveryOrigin' },
      {
        $set: {
          formattedAddress: snapshot.formattedAddress,
          googleMapsUrl: snapshot.googleMapsUrl,
          placeId: snapshot.placeId,
          lat: snapshot.lat,
          lng: snapshot.lng,
          updatedAt: new Date(),
        },
      },
    );
  return {
    text: configured.text,
    formattedAddress: snapshot.formattedAddress,
    lat: snapshot.lat,
    lng: snapshot.lng,
    placeId: snapshot.placeId,
    googleMapsUrl: snapshot.googleMapsUrl ?? configured.googleMapsUrl,
  };
}

/**
 * Plan a trip: validate eligibility, resolve the origin, group orders into
 * unique delivery stops, and optimize the stop sequence through the
 * configured provider. Nothing is persisted. When manualOrder is supplied,
 * the given order is kept and real road costs are computed for that exact
 * sequence (respectOrder).
 */
export async function planTrip(actor: Session, rawInput: unknown): Promise<TripProposal> {
  const input = planInputSchema.parse(rawInput);
  const db = await getDb();

  // Origin: always the configured Default Starting Address — no per-trip
  // overrides exist. Missing or invalid configuration blocks planning with
  // an actionable error; there is never a silent fallback.
  const origin = await requireRoutableOrigin(db);

  const orders = await loadProposalOrders(db, input.orderIds);
  const paidByOrder = await loadPaymentsMap(db, orders);

  const orderList = input.manualOrder
    ? input.manualOrder.map((id) => {
        const order = orders.find((candidate) => candidate._id.toString() === id);
        if (!order) throw conflict('Manual sequence does not match the selected orders');
        return order;
      })
    : orders;
  if (input.manualOrder && input.manualOrder.length !== orders.length) {
    throw conflict('Manual sequence must include every selected order exactly once');
  }

  // Route optimization runs over unique physical stops, not individual
  // orders: five customers at Chợ Tân Bình are one destination. The optimize
  // key encodes the location identity plus the grouped order ids so the
  // result maps back to the group.
  const groups = groupOrdersIntoStops(orderList);
  const optimizeStops = [...groups.entries()].map(([locationKey, grouped]) => ({
    key: grouped.map((order) => order._id.toString()).join('::'),
    point: toPoint(grouped[0]!.locationSnapshot!),
    locationKey,
  }));

  const provider = getRoutingProvider();
  let result: OptimizeResult;
  try {
    result = await provider.optimize({
      origin: toPoint({ ...origin, text: origin.text }),
      stops: optimizeStops.map((stop) => ({ key: stop.key, point: stop.point })),
      // Traffic-aware routing requires a future departure time — a few
      // minutes of loading-the-car buffer is both valid and realistic.
      departureTime: new Date(Date.now() + 5 * 60 * 1000),
      respectOrder: Boolean(input.manualOrder),
    });
  } catch (error) {
    // Failure handling: never block the family from delivering. Fall back to
    // an explicitly labeled manual sequence with no invented estimates —
    // the warning surfaces the Vietnamese explanation in the preview.
    console.error(`Routing provider '${provider.name}' failed, using manual fallback:`, error);
    const { manualProvider } = await import('@/server/routing/manual');
    result = await manualProvider.optimize({
      origin: toPoint({ ...origin, text: origin.text }),
      stops: optimizeStops.map((stop) => ({ key: stop.key, point: stop.point })),
      departureTime: new Date(Date.now() + 5 * 60 * 1000),
      respectOrder: true,
    });
    result.warnings = [
      'Không tính được lộ trình qua Google Maps (thiếu khóa API, hết hạn mức, hoặc lỗi kết nối). Thứ tự hiện tại là thứ tự tự chọn — không có ước tính đường đi. Chuyến giao vẫn hoạt động bình thường.',
    ];
  }

  return buildProposal(orders, paidByOrder, result, origin, {
    businessDate: input.businessDate,
    manualSequence: Boolean(input.manualOrder) || !result.optimized,
  });
}

// ---------------------------------------------------------------------------
// Starting a trip
// ---------------------------------------------------------------------------

const startInputSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  orderedIds: z.array(objectIdSchema).min(1).max(25),
  routeMetadata: z.object({
    provider: z.string().max(40),
    optimized: z.boolean(),
    totalDistanceMeters: z.number().nullable(),
    totalDurationSeconds: z.number().nullable(),
    polyline: z.string().max(20000).optional(),
    manualOverride: z.boolean(),
  }),
  creationIdempotencyKey: z.string().trim().min(8).max(120),
});

async function nextTripNumber(db: Db, businessDate: string, session: ClientSession) {
  const counter = await db
    .collection<CounterDocument>('counters')
    .findOneAndUpdate(
      { _id: `trip:${businessDate}` },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
  const sequence = counter?.sequence ?? 1;
  return `CG-${businessDate.replaceAll('-', '')}-${String(sequence).padStart(2, '0')}`;
}

export async function getActiveTrip() {
  const db = await getDb();
  return tripsCollection(db).findOne({ activeKey: 'active', deletedAt: { $exists: false } });
}

/** Build the immutable per-order snapshot embedded in a stop. */
function stopOrderSnapshot(
  order: OrderDocument,
  paidAtStartCents: number,
): TripStopOrder {
  return {
    orderId: order._id,
    orderNumber: order.orderNumber,
    customerName: order.customerSnapshot.displayName,
    customerPhone: order.customerSnapshot.phoneE164,
    unit: order.locationSnapshot?.unit,
    deliveryInstructions: order.deliveryInstructions,
    itemsSummary: {
      lines: summarizeItemLines(order.items),
      unitCount: order.items.reduce((sum, item) => sum + itemQuantity(item), 0),
      allergyNotes: order.items
        .filter((item) => item.allergyFlag)
        .map((item) => item.note || item.productName),
      customNotes: order.items
        .filter((item) => item.note && !item.allergyFlag)
        .map((item) => `${item.productName}: ${item.note}`),
    },
    totalCents: orderTotalCents(order),
    paidAtStartCents,
    requestedWindow: order.requestedWindow
      ? { startLocal: order.requestedWindow.startLocal, endLocal: order.requestedWindow.endLocal }
      : undefined,
    status: 'pending' as const,
  };
}

/**
 * Atomically claim orders and persist the confirmed trip. Orders sharing a
 * physical location become one stop. The partial unique index on activeKey
 * enforces one active trip globally — a concurrent or duplicate start fails
 * cleanly. Idempotent via creationIdempotencyKey.
 */
export async function startTrip(actor: Session, rawInput: unknown) {
  const input = startInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();

  // The snapshot always comes from the configured Default Starting Address
  // as it is right now — client-supplied origin data is never trusted, so
  // later setting changes cannot alter this trip and vice versa.
  const origin = await requireRoutableOrigin(db);

  const existingKey = await tripsCollection(db).findOne({
    creationIdempotencyKey: input.creationIdempotencyKey,
  });
  if (existingKey) return { tripId: existingKey._id.toString(), replayed: true as const };

  const orderedList = input.orderedIds.map((id) => id);
  const orders = await loadProposalOrders(db, orderedList);
  if (orders.length !== new Set(orderedList).size) throw conflict('Some orders are missing');
  const paidAtStart = await loadPaymentsMap(db, orders);

  // Build grouped stop snapshots in the confirmed sequence. The input order
  // comes from the accepted proposal, already contiguous by location —
  // grouping is recomputed deterministically regardless.
  const byId = new Map(orders.map((order) => [order._id.toString(), order]));
  const sequencedOrders = orderedList.map((id) => byId.get(id)!);
  const groups = groupOrdersIntoStops(sequencedOrders);
  const now = new Date();
  const stops: TripStop[] = [...groups.entries()].map(([locationKey, grouped], index) => {
    const location = grouped[0]!.locationSnapshot!;
    return {
      stopId: crypto.randomUUID(),
      sequence: index,
      locationKey,
      addressText: location.text,
      formattedAddress: location.formattedAddress,
      googleMapsUrl: location.googleMapsUrl,
      placeId: location.placeId,
      lat: location.lat,
      lng: location.lng,
      orders: grouped.map((order) =>
        stopOrderSnapshot(order, paidAtStart.get(order._id.toString()) ?? 0),
      ),
    };
  });

  let tripId: ObjectId | undefined;
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      // Claim every order atomically — any concurrent state change fails the
      // whole transaction.
      for (const order of orders) {
        const claim = await ordersCollection(db).updateOne(
          {
            _id: order._id,
            state: 'open',
            tripId: { $exists: false },
            deletedAt: { $exists: false },
            deliveryReturn: { $exists: false },
          },
          {
            $set: { state: 'assigned' as const, updatedAt: now, updatedBy: actor.device },
            $inc: { version: 1 },
          },
          { session },
        );
        if (claim.matchedCount === 0) {
          throw conflict(`Order ${order.orderNumber} is no longer available for a trip`);
        }
      }
      // Attach the trip reference once we know the id — claim first, then
      // stamp. Both happen inside the same transaction.
      const tripNumber = await nextTripNumber(db, input.businessDate, session);
      const newTripId = new ObjectId();
      for (const order of orders) {
        await ordersCollection(db).updateOne(
          { _id: order._id },
          { $set: { tripId: newTripId } },
          { session },
        );
      }
      const trip: Omit<TripDocument, '_id'> = {
        tripNumber,
        device: actor.device,
        businessDate: input.businessDate,
        status: 'active',
        activeKey: 'active',
        originSnapshot: origin,
        stops,
        routeMetadata: {
          provider: input.routeMetadata.provider,
          optimized: input.routeMetadata.optimized,
          generatedAt: now,
          totalDistanceMeters: input.routeMetadata.totalDistanceMeters,
          totalDurationSeconds: input.routeMetadata.totalDurationSeconds,
          polyline: input.routeMetadata.polyline,
          manualOverride: input.routeMetadata.manualOverride,
        },
        version: 1,
        startedAt: now,
        createdAt: now,
        updatedAt: now,
        creationIdempotencyKey: input.creationIdempotencyKey,
      };
      await tripsCollection(db).insertOne({ ...trip, _id: newTripId } as TripDocument, { session });
      tripId = newTripId;
      await writeAudit(
        db,
        actor,
        {
          action: 'trip.start',
          entityType: 'trip',
          entityId: newTripId.toString(),
          changedFields: ['stops', 'status'],
        },
        session,
      );
    });
  } catch (error) {
    // Unique activeKey violation → another trip is already active.
    if ((error as { code?: number }).code === 11000) {
      throw conflict('Another delivery trip is already active. End it before starting a new one.');
    }
    throw error;
  } finally {
    await session.endSession();
  }

  if (!tripId) throw new Error('Trip creation did not complete');
  return { tripId: tripId.toString(), replayed: false as const };
}

// ---------------------------------------------------------------------------
// Active trip operations
// ---------------------------------------------------------------------------

async function loadTrip(db: Db, tripIdInput: unknown) {
  const tripId = objectIdSchema.parse(tripIdInput);
  const trip = await tripsCollection(db).findOne({ _id: new ObjectId(tripId) });
  if (!trip) throw notFound('Trip not found');
  return trip;
}

/** Every order entry across every stop of the trip. */
function allStopOrders(trip: TripDocument) {
  return trip.stops.flatMap((stop) => stop.orders);
}

/** True when no order in the trip remains pending. */
function allOrdersResolved(stops: TripStop[]): boolean {
  return stops.every((stop) => stop.orders.every((order) => order.status !== 'pending'));
}

const completeOrderInputSchema = z.object({
  tripId: objectIdSchema,
  stopId: z.string().min(8).max(120),
  orderId: objectIdSchema,
  outcome: z.enum(['delivered_paid', 'delivered_unpaid']),
  paymentMethod: z.enum(['cash', 'zelle']).optional(),
  expectedVersion: z.number().int().min(1),
  idempotencyKey: z.string().trim().min(8).max(120),
  // Optional tip recorded atomically with the completion — separate from the
  // order payment, never reducing the balance, possibly another method.
  tipCents: z.number().int().min(0).max(100000).optional(),
  tipMethod: z.enum(['cash', 'zelle']).optional(),
});

/**
 * Complete one order at a stop — independently of every other order in the
 * trip. 'delivered_paid' collects the full outstanding balance with the
 * chosen method (no payment is created when the order is already fully
 * paid); 'delivered_unpaid' marks the food as handed over while the balance
 * stays open, confirmable later even after the trip ends. Delivery and
 * payment are recorded atomically; replays are idempotent.
 */
export async function completeStopOrder(actor: Session, rawInput: unknown) {
  const input = completeOrderInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');
  const entry = stop.orders.find((candidate) => candidate.orderId.toString() === input.orderId);
  if (!entry) throw notFound('Order not found at this stop');

  // Idempotent replay: same key already completed this exact entry.
  if (entry.status === 'delivered' && entry.completionIdempotencyKey === input.idempotencyKey) {
    return { replayed: true as const };
  }

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const freshTrip = await tripsCollection(db).findOne({ _id: trip._id }, { session });
      if (!freshTrip) throw notFound('Trip not found');
      if (freshTrip.status === 'closed') throw conflict('Trip is already closed');
      const freshStop = freshTrip.stops.find((candidate) => candidate.stopId === input.stopId);
      const freshEntry = freshStop?.orders.find(
        (candidate) => candidate.orderId.toString() === input.orderId,
      );
      if (!freshEntry) throw notFound('Order not found at this stop');
      if (freshEntry.status === 'delivered') {
        throw conflict('This order is already delivered. Refresh to see the latest state.');
      }
      if (freshEntry.status !== 'pending') {
        throw conflict('This order is no longer pending at this stop.');
      }

      const order = await ordersCollection(db).findOne(
        { _id: freshEntry.orderId },
        { session },
      );
      if (!order) throw notFound('Order not found');
      if (order.deletedAt) throw conflict('Cannot complete delivery on a deleted order');
      if (order.state !== 'assigned' || !order.tripId?.equals(trip._id)) {
        throw conflict('Order is no longer assigned to this trip');
      }

      // Payment semantics: collect exactly the remaining balance, never
      // duplicate. The ledger lock plus the deterministic idempotency key
      // make repeated taps safe.
      if (input.outcome === 'delivered_paid') {
        const events = await db
          .collection<PaymentEventDocument>('paymentEvents')
          .find({ orderId: order._id }, { session })
          .toArray();
        const balance = orderTotalCents(order) - netPaymentCents(events);
        if (balance > 0) {
          if (!input.paymentMethod) {
            throw new ServiceError(
              'Chọn hình thức thanh toán để xác nhận đã thu tiền.',
              'validation',
            );
          }
          await insertPaymentWithLedgerLock({
            db,
            session,
            actor,
            input: {
              orderId: order._id,
              tripId: trip._id,
              kind: 'receipt',
              cents: balance,
              method: input.paymentMethod,
              receivedAt: now,
              idempotencyKey: `${input.idempotencyKey}-payment`,
            },
          });
        }
      }

      // Optional tip: recorded in the same transaction with a deterministic
      // key — repeated taps cannot duplicate it, and it never counts toward
      // the order balance. Method defaults to the order payment method.
      if (input.tipCents && input.tipCents > 0) {
        const method = input.tipMethod ?? input.paymentMethod;
        if (!method) {
          throw new ServiceError('Chọn hình thức thu tiền tip.', 'validation');
        }
        await insertPaymentWithLedgerLock({
          db,
          session,
          actor,
          input: {
            orderId: order._id,
            tripId: trip._id,
            kind: 'tip',
            cents: input.tipCents,
            method,
            receivedAt: now,
            idempotencyKey: `${input.idempotencyKey}-tip`,
          },
        });
      }

      const orderUpdate = await ordersCollection(db).updateOne(
        { _id: order._id, state: 'assigned' },
        {
          $set: {
            state: 'delivered' as const,
            fulfilledAt: now,
            updatedAt: now,
            updatedBy: actor.device,
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (orderUpdate.matchedCount === 0) {
        throw conflict('Order state changed concurrently. Refresh and retry.');
      }

      const stops = freshTrip.stops.map((candidate) =>
        candidate.stopId === input.stopId
          ? {
              ...candidate,
              orders: candidate.orders.map((orderEntry) =>
                orderEntry.orderId.toString() === input.orderId
                  ? {
                      ...orderEntry,
                      status: 'delivered' as const,
                      outcome: input.outcome,
                      completedAt: now,
                      completionIdempotencyKey: input.idempotencyKey,
                    }
                  : orderEntry,
              ),
            }
          : candidate,
      );
      const resolved = allOrdersResolved(stops);
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            stops: stops as TripStop[],
            updatedAt: now,
            ...(resolved ? { status: 'returning' as const, returnedAt: now } : {}),
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (tripUpdate.matchedCount === 0) {
        throw conflict('Trip changed concurrently. Refresh and retry.');
      }
      await writeAudit(
        db,
        actor,
        {
          action: 'trip.completeStopOrder',
          entityType: 'trip',
          entityId: trip._id.toString(),
          changedFields: ['stops'],
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
  return { replayed: false as const };
}

const deferInputSchema = z.object({
  tripId: objectIdSchema,
  stopId: z.string().min(8).max(120),
  orderIds: z.array(objectIdSchema).min(1).max(25),
  reason: z.string().trim().max(300).default(''),
  expectedVersion: z.number().int().min(1),
});

/**
 * Defer one or more orders at a stop ("Hẹn lại"): the entries remain in the
 * trip as historical records with status 'deferred', while the orders
 * themselves are released — back to open state, trip assignment and lock
 * cleared — so they can join a future trip. Kitchen, packaging, payment,
 * and customer data are all preserved; nothing is canceled or refunded.
 * Atomic across the whole batch.
 */
export async function deferStopOrders(actor: Session, rawInput: unknown) {
  const input = deferInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const freshTrip = await tripsCollection(db).findOne({ _id: trip._id }, { session });
      if (!freshTrip) throw notFound('Trip not found');
      if (freshTrip.status === 'closed') throw conflict('Trip is already closed');
      const freshStop = freshTrip.stops.find((candidate) => candidate.stopId === input.stopId);
      if (!freshStop) throw notFound('Stop not found');

      for (const orderId of input.orderIds) {
        const entry = freshStop.orders.find((candidate) => candidate.orderId.toString() === orderId);
        if (!entry) throw notFound('Order not found at this stop');
        if (entry.status !== 'pending') {
          throw conflict('Only pending orders can be deferred');
        }
        const order = await ordersCollection(db).findOne(
          { _id: new ObjectId(orderId) },
          { session },
        );
        if (!order) throw notFound('Order not found');
        if (order.state !== 'assigned' || !order.tripId?.equals(trip._id)) {
          throw conflict('Order is no longer assigned to this trip');
        }
        // Release the assignment lock — the order is eligible again.
        await ordersCollection(db).updateOne(
          { _id: order._id },
          {
            $set: { state: 'open' as const, updatedAt: now, updatedBy: actor.device },
            $unset: { tripId: '' },
            $inc: { version: 1 },
          },
          { session },
        );
      }

      const deferredSet = new Set(input.orderIds);
      const stops = freshTrip.stops.map((candidate) =>
        candidate.stopId === input.stopId
          ? {
              ...candidate,
              orders: candidate.orders.map((orderEntry) =>
                deferredSet.has(orderEntry.orderId.toString())
                  ? {
                      ...orderEntry,
                      status: 'deferred' as const,
                      completedAt: now,
                      exceptionType: 'deferred' as const,
                      exceptionReason: input.reason.trim() || undefined,
                    }
                  : orderEntry,
              ),
            }
          : candidate,
      );
      const resolved = allOrdersResolved(stops);
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            stops,
            updatedAt: now,
            ...(resolved ? { status: 'returning' as const, returnedAt: now } : {}),
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (tripUpdate.matchedCount === 0) {
        throw conflict('Trip changed concurrently. Refresh and retry.');
      }
      await writeAudit(
        db,
        actor,
        {
          action: 'trip.deferStopOrders',
          entityType: 'trip',
          entityId: trip._id.toString(),
          changedFields: ['stops'],
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
}

const returnInputSchema = z.object({
  tripId: objectIdSchema,
  stopId: z.string().min(8).max(120),
  orderId: objectIdSchema,
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().max(300).default(''),
  exceptionType: z.enum(['customer_unavailable', 'incorrect_address']).default(
    'customer_unavailable',
  ),
});

/**
 * Return an order for kitchen review — the food physically comes back and
 * the kitchen decides whether it can be re-delivered. Distinct from
 * deferral, which simply re-queues the order for a future trip.
 */
export async function returnStopOrder(actor: Session, rawInput: unknown) {
  const input = returnInputSchema.parse(rawInput);
  if (!input.reason.trim()) {
    throw new ServiceError('A reason is required when returning an order', 'validation');
  }
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');
  const entry = stop.orders.find((candidate) => candidate.orderId.toString() === input.orderId);
  if (!entry) throw notFound('Order not found at this stop');
  if (entry.status !== 'pending') throw conflict('Only pending orders can be returned');

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await ordersCollection(db).findOne({ _id: entry.orderId }, { session });
      if (!order) throw notFound('Order not found');
      if (order.state !== 'assigned') throw conflict('Order is no longer assigned to this trip');
      await ordersCollection(db).updateOne(
        { _id: order._id },
        {
          $set: {
            state: 'open' as const,
            deliveryReturn: { reason: input.reason.trim(), at: now, tripId: trip._id },
            updatedAt: now,
            updatedBy: actor.device,
          },
          $unset: { tripId: '' },
          $inc: { version: 1 },
        },
        { session },
      );
      const freshTrip = await tripsCollection(db).findOne({ _id: trip._id }, { session });
      if (!freshTrip) throw notFound('Trip not found');
      const stops = freshTrip.stops.map((candidate) =>
        candidate.stopId === input.stopId
          ? {
              ...candidate,
              orders: candidate.orders.map((orderEntry) =>
                orderEntry.orderId.toString() === input.orderId
                  ? {
                      ...orderEntry,
                      status: 'returned' as const,
                      completedAt: now,
                      exceptionType: input.exceptionType,
                      exceptionReason: input.reason.trim(),
                    }
                  : orderEntry,
              ),
            }
          : candidate,
      );
      const resolved = allOrdersResolved(stops);
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            stops,
            updatedAt: now,
            ...(resolved ? { status: 'returning' as const, returnedAt: now } : {}),
          },
          $inc: { version: 1 },
        },
        { session },
      );
      if (tripUpdate.matchedCount === 0)
        throw conflict('Trip changed concurrently. Refresh and retry.');
      await writeAudit(
        db,
        actor,
        {
          action: 'trip.returnStopOrder',
          entityType: 'trip',
          entityId: trip._id.toString(),
          changedFields: ['stops'],
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
}

/**
 * Release a returned order back to the ready queue after kitchen review —
 * explicit, never automatic.
 */
export async function releaseReturnedOrder(actor: Session, orderIdInput: unknown) {
  const orderId = objectIdSchema.parse(orderIdInput);
  const db = await getDb();
  const now = new Date();
  const result = await ordersCollection(db).updateOne(
    {
      _id: new ObjectId(orderId),
      deliveryReturn: { $exists: true },
      deletedAt: { $exists: false },
    },
    {
      $unset: { deliveryReturn: '' },
      $set: { updatedAt: now, updatedBy: actor.device },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0) throw conflict('Order is not awaiting kitchen review');
  await writeAudit(db, actor, {
    action: 'order.releaseReturn',
    entityType: 'order',
    entityId: orderId,
    changedFields: ['deliveryReturn'],
  });
}

/** True when a stop still has work: at least one pending order. */
function stopUnresolved(stop: TripStop): boolean {
  return stop.orders.some((order) => order.status === 'pending');
}

/** Manually reorder the remaining (unresolved) stops. Stops with no pending
 * orders keep their exact positions. */
export async function reorderStops(actor: Session, rawInput: unknown) {
  const input = z
    .object({
      tripId: objectIdSchema,
      orderedStopIds: z.array(z.string().min(8).max(120)).min(1).max(25),
      expectedVersion: z.number().int().min(1),
    })
    .parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const unresolved = trip.stops.filter(stopUnresolved);
  const unresolvedIds = new Set(unresolved.map((stop) => stop.stopId));
  const givenIds = new Set(input.orderedStopIds);
  if (unresolvedIds.size !== givenIds.size || ![...unresolvedIds].every((id) => givenIds.has(id))) {
    throw conflict('The reorder must include every remaining stop exactly once');
  }
  const position = new Map(input.orderedStopIds.map((id, index) => [id, index]));
  const stops = trip.stops.map((stop) =>
    unresolvedIds.has(stop.stopId) ? { ...stop, sequence: position.get(stop.stopId)! } : stop,
  );
  const now = new Date();
  const result = await tripsCollection(db).updateOne(
    { _id: trip._id, version: input.expectedVersion },
    { $set: { stops, updatedAt: now, 'routeMetadata.manualOverride': true }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
  await writeAudit(db, actor, {
    action: 'trip.reorderStops',
    entityType: 'trip',
    entityId: trip._id.toString(),
    changedFields: ['stops'],
  });
}

/** Reoptimize the remaining route over unique stops. Stops without pending
 * orders are preserved exactly; unresolved stops are re-sequenced by the
 * provider using the trip's snapshotted origin. */
export async function reoptimizeTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({ tripId: objectIdSchema, expectedVersion: z.number().int().min(1) })
    .parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'closed') throw conflict('Trip is closed');
  const unresolved = trip.stops.filter(stopUnresolved).sort((a, b) => a.sequence - b.sequence);
  if (unresolved.length < 2) throw conflict('Nothing to reoptimize');

  const provider = getRoutingProvider();
  let result: OptimizeResult;
  try {
    result = await provider.optimize({
      origin: toPoint(trip.originSnapshot),
      stops: unresolved.map((stop) => ({
        key: stop.stopId,
        point: {
          lat: stop.lat,
          lng: stop.lng,
          placeId: stop.placeId,
          address: stop.formattedAddress ?? stop.addressText,
        },
      })),
      departureTime: new Date(Date.now() + 5 * 60 * 1000),
    });
  } catch (error) {
    console.error(`Reoptimization failed for trip ${trip._id}:`, error);
    throw new ServiceError(
      'Route optimization failed. Keep the manual sequence or retry.',
      'validation',
    );
  }

  const position = new Map(result.orderedKeys.map((key, index) => [key, index]));
  const unresolvedIds = new Set(unresolved.map((stop) => stop.stopId));
  const stops = trip.stops.map((stop) =>
    unresolvedIds.has(stop.stopId)
      ? {
          ...stop,
          sequence: position.get(stop.stopId)!,
          legDistanceMeters:
            result.legs.find((leg) => leg.arriveStopKey === stop.stopId)?.distanceMeters ??
            stop.legDistanceMeters,
          legDurationSeconds:
            result.legs.find((leg) => leg.arriveStopKey === stop.stopId)?.durationSeconds ??
            stop.legDurationSeconds,
        }
      : stop,
  );
  const now = new Date();
  const update = await tripsCollection(db).updateOne(
    { _id: trip._id, version: input.expectedVersion },
    {
      $set: {
        stops,
        updatedAt: now,
        routeMetadata: {
          ...trip.routeMetadata,
          provider: result.provider,
          optimized: result.optimized,
          generatedAt: result.generatedAt,
          totalDistanceMeters: result.totalDistanceMeters,
          totalDurationSeconds: result.totalDurationSeconds,
          polyline: result.polyline,
        },
      },
      $inc: { version: 1 },
    },
  );
  if (update.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
  await writeAudit(db, actor, {
    action: 'trip.reoptimize',
    entityType: 'trip',
    entityId: trip._id.toString(),
    changedFields: ['stops', 'routeMetadata'],
  });
}

/**
 * End the trip — explicit driver action. Refuses while any order at any
 * stop remains pending: every order must be delivered, deferred, or
 * returned first. Outstanding payments never block ending the trip.
 */
export async function endTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({ tripId: objectIdSchema, expectedVersion: z.number().int().min(1) })
    .parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'closed') return; // idempotent
  const pendingCount = allStopOrders(trip).filter((order) => order.status === 'pending').length;
  if (pendingCount > 0) {
    throw conflict('Deliver, defer, or return every pending order before ending the trip');
  }
  const now = new Date();
  const result = await tripsCollection(db).updateOne(
    { _id: trip._id, version: input.expectedVersion },
    {
      $set: { status: 'closed', endedAt: now, updatedAt: now },
      $unset: { activeKey: '' },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
  await writeAudit(db, actor, {
    action: 'trip.end',
    entityType: 'trip',
    entityId: trip._id.toString(),
    changedFields: ['status'],
  });
}

/**
 * Cancel an unfinished trip without marking undelivered orders as delivered.
 * Unresolved orders are released: back to the open state with trip
 * references cleared, without any delivery or return implications.
 * Completed deliveries, returned orders, and all recorded payments are
 * preserved exactly as they happened. Idempotent.
 */
export async function cancelTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({
      tripId: objectIdSchema,
      expectedVersion: z.number().int().min(1),
      reason: z.string().trim().min(3).max(300),
    })
    .parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'closed') throw conflict('Trip is already closed');
  if (trip.status === 'canceled') return; // idempotent

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const freshTrip = await tripsCollection(db).findOne({ _id: trip._id }, { session });
      if (!freshTrip) throw notFound('Trip not found');
      // Release every pending order; entries become canceled records.
      const stops = freshTrip.stops.map((stop) => ({
        ...stop,
        orders: stop.orders.map((orderEntry) =>
          orderEntry.status === 'pending'
            ? {
                ...orderEntry,
                status: 'canceled' as const,
                completedAt: now,
                exceptionType: 'tripCanceled' as const,
                exceptionReason: input.reason,
              }
            : orderEntry,
        ),
      }));
      for (const stop of freshTrip.stops) {
        for (const orderEntry of stop.orders) {
          if (orderEntry.status !== 'pending') continue;
          await ordersCollection(db).updateOne(
            { _id: orderEntry.orderId, state: 'assigned' },
            {
              $set: { state: 'open' as const, updatedAt: now, updatedBy: actor.device },
              $unset: { tripId: '' },
              $inc: { version: 1 },
            },
            { session },
          );
        }
      }
      const update = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            status: 'canceled' as const,
            cancelReason: input.reason,
            stops,
            endedAt: now,
            updatedAt: now,
          },
          $unset: { activeKey: '' },
          $inc: { version: 1 },
        },
        { session },
      );
      if (update.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
      await writeAudit(
        db,
        actor,
        {
          action: 'trip.cancel',
          entityType: 'trip',
          entityId: trip._id.toString(),
          changedFields: ['status', 'stops'],
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }
}

// ---------------------------------------------------------------------------
// History and reporting reads
// ---------------------------------------------------------------------------

export async function listTripsForDate(businessDate: string) {
  const db = await getDb();
  return tripsCollection(db)
    .find({ businessDate, deletedAt: { $exists: false } })
    .sort({ startedAt: -1 })
    .toArray();
}

/** Payments recorded during a trip, for the history view's during-trip
 * collection breakdown. */
export async function listTripPayments(tripIdInput: unknown) {
  const tripId = objectIdSchema.parse(tripIdInput);
  const db = await getDb();
  return db
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ tripId: new ObjectId(tripId) })
    .sort({ receivedAt: 1 })
    .toArray();
}

// ---------------------------------------------------------------------------
// Trip deletion (recoverable) — hidden from history, never affects orders
// ---------------------------------------------------------------------------

export async function deleteTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const db = await getDb();
  const now = new Date();
  const trips = await tripsCollection(db)
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, deletedAt: { $exists: false } })
    .toArray();
  if (trips.length !== ids.length) throw conflict('Some trips are missing or already deleted');
  for (const trip of trips) {
    if (trip.status === 'active' || trip.status === 'returning') {
      throw conflict(
        `Chuyến ${trip.tripNumber} vẫn đang hoạt động — kết thúc hoặc hủy trước khi xóa.`,
      );
    }
  }
  await tripsCollection(db).updateMany(
    { _id: { $in: ids.map((id) => new ObjectId(id)) } },
    { $set: { deletedAt: now, deletedBy: actor.device, updatedAt: now }, $inc: { version: 1 } },
  );
  await writeAudit(db, actor, {
    action: 'trip.delete',
    entityType: 'trip',
    entityId: ids.join(','),
    changedFields: ['deletedAt'],
  });
}

export async function restoreTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const db = await getDb();
  const now = new Date();
  await tripsCollection(db).updateMany(
    { _id: { $in: ids.map((id) => new ObjectId(id)) }, deletedAt: { $exists: true } },
    { $unset: { deletedAt: '', deletedBy: '' }, $set: { updatedAt: now }, $inc: { version: 1 } },
  );
  await writeAudit(db, actor, {
    action: 'trip.restore',
    entityType: 'trip',
    entityId: ids.join(','),
    changedFields: ['deletedAt'],
  });
}

/**
 * Permanently delete trips from the trash — the documents are destroyed but
 * orders, deliveries, payments, and revenue are never affected. Irreversible.
 */
export async function permanentDeleteTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const db = await getDb();
  const trips = await tripsCollection(db)
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray();
  for (const trip of trips) {
    if (!trip.deletedAt) {
      throw conflict('Permanent deletion is only possible from the trash');
    }
    if (trip.status === 'active' || trip.status === 'returning') {
      throw conflict('Cannot permanently delete a live trip');
    }
  }
  await tripsCollection(db).deleteMany({ _id: { $in: ids.map((id) => new ObjectId(id)) } });
  await writeAudit(db, actor, {
    action: 'trip.permanentDelete',
    entityType: 'trip',
    entityId: ids.join(','),
    changedFields: [],
  });
}

export async function listDeletedTrips(limit = 100) {
  const db = await getDb();
  return tripsCollection(db)
    .find({ deletedAt: { $exists: true } })
    .sort({ deletedAt: -1 })
    .limit(limit)
    .toArray();
}
