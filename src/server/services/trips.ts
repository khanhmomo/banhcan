import 'server-only';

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
} from '@/server/db/types';
import { getRoutingProvider } from '@/server/routing';
import type { OptimizeResult, RoutablePoint } from '@/server/routing/types';
import { writeAudit } from '@/server/services/audit';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { isRoutable } from '@/server/services/locations';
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

export type TripProposalStop = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  lat?: number;
  lng?: number;
  unit?: string;
  deliveryInstructions: string;
  trays: number;
  individuals: number;
  allergyNotes: string[];
  customNotes: string[];
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  windowStart?: string;
  windowEnd?: string;
  legDistanceMeters?: number | null;
  legDurationSeconds?: number | null;
  etaLocal?: string;
  windowWarning?: string;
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
  orderedIds: string[];
  totalDistanceMeters: number | null;
  totalDurationSeconds: number | null;
  polyline?: string;
  provider: string;
  optimized: boolean;
  manualSequence: boolean;
  warnings: string[];
  totals: {
    orderCount: number;
    trays: number;
    individuals: number;
    collectedCents: number;
    outstandingCents: number;
  };
  generatedAt: string;
};

function toPoint(snapshot: {
  lat?: number;
  lng?: number;
  placeId?: string;
  formattedAddress?: string;
  text?: string;
}): RoutablePoint {
  return {
    lat: snapshot.lat,
    lng: snapshot.lng,
    placeId: snapshot.placeId,
    address: snapshot.formattedAddress ?? snapshot.text,
  };
}

async function loadProposalOrders(db: Db, orderIds: string[]) {
  const ids = orderIds.map((id) => new ObjectId(id));
  const orders = await ordersCollection(db)
    .find({ _id: { $in: ids } })
    .toArray();
  if (orders.length !== ids.length) throw notFound('Some orders were not found');
  const ineligible = orders.filter((order) => !tripEligible(order));
  if (ineligible.length > 0) {
    throw conflict(
      `Orders not eligible for a trip: ${ineligible.map((order) => order.orderNumber).join(', ')}`,
    );
  }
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
    map.set(key, (map.get(key) ?? 0) + (event.kind === 'receipt' ? event.cents : -event.cents));
  }
  return map;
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
  const stops: TripProposalStop[] = result.orderedKeys.map((key, index) => {
    const order = byId.get(key)!;
    const leg = result.legs.find((candidate) => candidate.arriveStopKey === key);
    if (leg?.durationSeconds != null) elapsed += leg.durationSeconds;
    const eta = leg?.durationSeconds != null ? new Date(now.getTime() + elapsed * 1000) : null;
    if (leg?.durationSeconds != null) elapsed += SERVICE_SECONDS_PER_STOP;
    const paid = paidByOrder.get(key) ?? 0;
    const total = orderTotalCents(order);
    const allergyNotes = order.items
      .filter((item) => item.allergyFlag)
      .map((item) => item.note || item.productName);
    const customNotes = order.items
      .filter((item) => item.note && !item.allergyFlag)
      .map((item) => `${item.productName}: ${item.note}`);

    let windowWarning: string | undefined;
    if (eta && order.requestedWindow?.endLocal) {
      const [hours, minutes] = order.requestedWindow.endLocal.split(':').map(Number);
      const endMinutes = hours * 60 + minutes;
      const [etaHours, etaMins] = chicagoTimeHHmm(eta).split(':').map(Number);
      const etaMinutes = etaHours * 60 + etaMins;
      // ETA is computed in server-local terms; both are approximate — warn
      // only when clearly past the requested window end.
      if (etaMinutes > endMinutes + 15) {
        windowWarning = `Dự kiến đến trễ hơn khung giờ khách hẹn (${order.requestedWindow.startLocal}–${order.requestedWindow.endLocal})`;
      }
    }

    const location = order.locationSnapshot!;
    return {
      orderId: key,
      orderNumber: order.orderNumber,
      customerName: order.customerSnapshot.displayName,
      customerPhone: order.customerSnapshot.phoneE164,
      addressText: location.text,
      formattedAddress: location.formattedAddress,
      googleMapsUrl: location.googleMapsUrl,
      lat: location.lat,
      lng: location.lng,
      unit: location.unit,
      deliveryInstructions: order.deliveryInstructions,
      trays: order.items.filter((item) => item.productSku === 'TRAY').length,
      individuals: order.items.filter((item) => item.productSku === 'INDIVIDUAL').length,
      allergyNotes,
      customNotes,
      totalCents: total,
      paidCents: paid,
      balanceCents: total - paid,
      windowStart: order.requestedWindow?.startLocal,
      windowEnd: order.requestedWindow?.endLocal,
      legDistanceMeters: leg?.distanceMeters,
      legDurationSeconds: leg?.durationSeconds,
      etaLocal: eta ? chicagoTimeHHmm(eta) : undefined,
      windowWarning,
      ...(index === -1 ? {} : {}),
    };
  });

  const warnings: string[] = [...result.warnings];
  const windowed = stops.filter((stop) => stop.windowWarning);
  if (windowed.length > 0) {
    warnings.push(
      `Cảnh báo khung giờ: ${windowed.map((stop) => stop.customerName).join(', ')} có thể đến trễ hơn giờ khách hẹn.`,
    );
  }
  // Conflicting windows: two tight windows starting within one service+travel
  // gap of each other at different addresses.
  const timedStops = stops.filter((stop) => stop.windowStart && stop.windowEnd);
  for (let a = 0; a < timedStops.length; a += 1) {
    for (let b = a + 1; b < timedStops.length; b += 1) {
      const first = timedStops[a]!;
      const second = timedStops[b]!;
      if (
        first.windowStart === second.windowStart &&
        first.windowEnd === second.windowEnd &&
        first.addressText !== second.addressText
      ) {
        warnings.push(
          `${first.customerName} và ${second.customerName} hẹn cùng khung giờ ${first.windowStart}–${first.windowEnd} — không thể đến cả hai cùng lúc.`,
        );
      }
    }
  }

  const totals = {
    orderCount: stops.length,
    trays: stops.reduce((sum, stop) => sum + stop.trays, 0),
    individuals: stops.reduce((sum, stop) => sum + stop.individuals, 0),
    collectedCents: stops.reduce((sum, stop) => sum + stop.paidCents, 0),
    outstandingCents: stops.reduce((sum, stop) => sum + Math.max(stop.balanceCents, 0), 0),
  };

  return {
    businessDate: input.businessDate,
    origin,
    stops,
    orderedIds: result.orderedKeys,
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
 * Plan a trip: validate eligibility, resolve the origin, and compute a
 * proposed route through the configured provider. Nothing is persisted.
 * When manualOrder is supplied, the given order is kept and real road costs
 * are computed for that exact sequence (respectOrder).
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

  const provider = getRoutingProvider();
  let result: OptimizeResult;
  try {
    result = await provider.optimize({
      origin: toPoint({ ...origin, text: origin.text }),
      stops: orderList.map((order) => ({
        key: order._id.toString(),
        point: toPoint(order.locationSnapshot!),
      })),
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
      stops: orderList.map((order) => ({
        key: order._id.toString(),
        point: toPoint(order.locationSnapshot!),
      })),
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

/**
 * Atomically claim orders and persist the confirmed trip. The partial unique
 * index on activeKey enforces one active trip globally — a concurrent or
 * duplicate start fails cleanly. Idempotent via creationIdempotencyKey.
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

  const orders = await loadProposalOrders(db, input.orderedIds);
  if (orders.length !== input.orderedIds.length) throw conflict('Some orders are missing');
  const paidAtStart = await loadPaymentsMap(db, orders);

  // Build stop snapshots in the confirmed sequence.
  const byId = new Map(orders.map((order) => [order._id.toString(), order]));
  const now = new Date();
  const stops: TripStop[] = input.orderedIds.map((id, index) => {
    const order = byId.get(id)!;
    const location = order.locationSnapshot!;
    return {
      stopId: crypto.randomUUID(),
      orderId: order._id,
      sequence: index,
      status: 'pending' as const,
      orderNumber: order.orderNumber,
      customerName: order.customerSnapshot.displayName,
      customerPhone: order.customerSnapshot.phoneE164,
      addressText: location.text,
      formattedAddress: location.formattedAddress,
      googleMapsUrl: location.googleMapsUrl,
      placeId: location.placeId,
      lat: location.lat,
      lng: location.lng,
      unit: location.unit,
      deliveryInstructions: order.deliveryInstructions,
      itemsSummary: {
        trays: order.items.filter((item) => item.productSku === 'TRAY').length,
        individuals: order.items.filter((item) => item.productSku === 'INDIVIDUAL').length,
        allergyNotes: order.items
          .filter((item) => item.allergyFlag)
          .map((item) => item.note || item.productName),
        customNotes: order.items
          .filter((item) => item.note && !item.allergyFlag)
          .map((item) => `${item.productName}: ${item.note}`),
      },
      totalCents: orderTotalCents(order),
      paidAtStartCents: paidAtStart.get(id) ?? 0,
      requestedWindow: order.requestedWindow
        ? { startLocal: order.requestedWindow.startLocal, endLocal: order.requestedWindow.endLocal }
        : undefined,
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
        // tripId is written per-order below in one pass; see note.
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

const completeInputSchema = z.object({
  tripId: objectIdSchema,
  stopId: z.string().min(8).max(120),
  expectedVersion: z.number().int().min(1),
  idempotencyKey: z.string().trim().min(8).max(120),
  payment: z
    .object({
      amountCents: z.number().int().min(1).max(10_000_000),
      method: z.enum(['cash', 'zelle', 'venmo', 'other']),
    })
    .optional(),
  confirmUnpaid: z.boolean().default(false),
});

/**
 * Confirm a delivery: validate trip+order state, optionally record a payment
 * through the existing ledger lock, mark the order delivered, and advance the
 * trip — all in one transaction. Duplicate taps/retries are replayed
 * harmlessly via the stop's completion idempotency key.
 */
export async function completeStop(actor: Session, rawInput: unknown) {
  const input = completeInputSchema.parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();

  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');

  // Idempotent replay: the stop already completed with this exact key.
  if (stop.status === 'delivered' && stop.completionIdempotencyKey === input.idempotencyKey) {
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
      if (!freshStop) throw notFound('Stop not found');
      if (freshStop.status === 'delivered') {
        throw conflict('This stop is already delivered. Refresh to see the latest state.');
      }

      const order = await ordersCollection(db).findOne({ _id: freshStop.orderId }, { session });
      if (!order) throw notFound('Order not found');
      if (order.deletedAt) throw conflict('Cannot complete delivery on a deleted order');
      if (order.state !== 'assigned' || !order.tripId?.equals(trip._id)) {
        throw conflict('Order is no longer assigned to this trip');
      }

      if (input.payment) {
        await insertPaymentWithLedgerLock({
          db,
          session,
          actor,
          input: {
            orderId: order._id,
            tripId: trip._id,
            kind: 'receipt',
            cents: input.payment.amountCents,
            method: input.payment.method,
            receivedAt: now,
            idempotencyKey: `${input.idempotencyKey}-payment`,
          },
        });
      }

      // Balance-aware unpaid confirmation: completing with money still owed
      // (nothing collected, or a partial payment) requires explicit opt-in.
      // Fully paid orders complete without it.
      const events = await db
        .collection<PaymentEventDocument>('paymentEvents')
        .find({ orderId: order._id }, { session })
        .toArray();
      const netPaid = netPaymentCents(events);
      const balance = orderTotalCents(order) - netPaid;
      if (balance > 0 && !input.confirmUnpaid) {
        throw new ServiceError(
          'Confirming delivery without full payment requires explicit confirmation',
          'validation',
        );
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
              status: 'delivered' as const,
              completedAt: now,
              completionIdempotencyKey: input.idempotencyKey,
            }
          : candidate,
      );
      const allResolved = stops.every((candidate) => candidate.status !== 'pending');
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            stops: stops as TripStop[],
            updatedAt: now,
            ...(allResolved ? { status: 'returning' as const, returnedAt: now } : {}),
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
          action: 'trip.completeStop',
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

const exceptionInputSchema = z.object({
  tripId: objectIdSchema,
  stopId: z.string().min(8).max(120),
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().max(300).default(''),
});

/** Temporarily skip a stop — it remains in the trip and can be resumed. */
export async function skipStop(actor: Session, rawInput: unknown) {
  const input = exceptionInputSchema.parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');
  if (stop.status !== 'pending') throw conflict('Only pending stops can be skipped');
  const now = new Date();
  const result = await tripsCollection(db).updateOne(
    { _id: trip._id, version: input.expectedVersion },
    {
      $set: {
        stops: trip.stops.map((candidate) =>
          candidate.stopId === input.stopId
            ? {
                ...candidate,
                status: 'skipped' as const,
                exceptionType: 'skipped' as const,
                exceptionReason: input.reason || undefined,
              }
            : candidate,
        ),
        updatedAt: now,
      },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
  await writeAudit(db, actor, {
    action: 'trip.skipStop',
    entityType: 'trip',
    entityId: trip._id.toString(),
    changedFields: ['stops'],
  });
}

/** Resume a skipped stop back to pending. */
export async function resumeStop(actor: Session, rawInput: unknown) {
  const input = exceptionInputSchema.parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');
  if (stop.status !== 'skipped') throw conflict('Only skipped stops can be resumed');
  const now = new Date();
  const result = await tripsCollection(db).updateOne(
    { _id: trip._id, version: input.expectedVersion },
    {
      $set: {
        stops: trip.stops.map((candidate) => {
          if (candidate.stopId !== input.stopId) return candidate;
          const { exceptionType, exceptionReason, ...rest } = candidate;
          void exceptionType;
          void exceptionReason;
          return { ...rest, status: 'pending' as const };
        }),
        updatedAt: now,
      },
      $inc: { version: 1 },
    },
  );
  if (result.matchedCount === 0) throw conflict('Trip changed concurrently. Refresh and retry.');
  await writeAudit(db, actor, {
    action: 'trip.resumeStop',
    entityType: 'trip',
    entityId: trip._id.toString(),
    changedFields: ['stops'],
  });
}

const returnInputSchema = exceptionInputSchema.extend({
  exceptionType: z.enum(['customer_unavailable', 'incorrect_address', 'returned']),
});

/**
 * Return an undelivered order. The stop closes as returned; the order goes
 * back to open state but is NOT eligible for trips again — it carries a
 * deliveryReturn marker requiring kitchen review before release. Never
 * silently marked delivered.
 */
export async function returnStop(actor: Session, rawInput: unknown) {
  const input = returnInputSchema.parse(rawInput);
  if (!input.reason.trim()) {
    throw new ServiceError('A reason is required when returning an order', 'validation');
  }
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  const stop = trip.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop) throw notFound('Stop not found');
  if (stop.status !== 'pending' && stop.status !== 'skipped') {
    throw conflict('Only unresolved stops can be returned');
  }

  const now = new Date();
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await ordersCollection(db).findOne({ _id: stop.orderId }, { session });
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
              status: 'returned' as const,
              completedAt: now,
              exceptionType: input.exceptionType,
              exceptionReason: input.reason.trim(),
            }
          : candidate,
      );
      const allResolved = stops.every((candidate) => candidate.status !== 'pending');
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            stops,
            updatedAt: now,
            ...(allResolved ? { status: 'returning' as const, returnedAt: now } : {}),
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
          action: 'trip.returnStop',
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

/** Manually reorder the remaining (unresolved) stops. Completed stops are
 * always preserved exactly. */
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
  const unresolved = trip.stops.filter(
    (stop) => stop.status === 'pending' || stop.status === 'skipped',
  );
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

/** Reoptimize the remaining route. Completed stops are preserved exactly;
 * unresolved stops are re-sequenced by the provider. */
export async function reoptimizeTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({ tripId: objectIdSchema, expectedVersion: z.number().int().min(1) })
    .parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'closed') throw conflict('Trip is closed');
  const unresolved = trip.stops
    .filter((stop) => stop.status === 'pending' || stop.status === 'skipped')
    .sort((a, b) => a.sequence - b.sequence);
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
    unresolvedIds.has(stop.stopId) ? { ...stop, sequence: position.get(stop.stopId)! } : stop,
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
 * End the trip — explicit driver action. Refuses while pending stops remain;
 * skipped stops must be resumed or returned first.
 */
export async function endTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({ tripId: objectIdSchema, expectedVersion: z.number().int().min(1) })
    .parse(rawInput);
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'closed') return; // idempotent
  const pendingCount = trip.stops.filter((stop) => stop.status === 'pending').length;
  if (pendingCount > 0) {
    throw conflict('Deliver or return every pending stop before ending the trip');
  }
  const skippedCount = trip.stops.filter((stop) => stop.status === 'skipped').length;
  if (skippedCount > 0) {
    throw conflict('Skipped stops must be resumed or returned before ending the trip');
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
 * Unresolved stops are released: their orders return to the open state with
 * trip references cleared, without any delivery or return implications.
 * Completed deliveries, returned stops, and all recorded payments are
 * preserved exactly as they happened. Idempotent.
 */
export async function cancelTrip(actor: Session, rawInput: unknown) {
  const input = z
    .object({
      tripId: objectIdSchema,
      expectedVersion: z.number().int().min(1),
      reason: z.string().max(500).optional(),
    })
    .parse(rawInput);
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trip = await loadTrip(db, input.tripId);
  if (trip.status === 'canceled') return { releasedCount: 0 }; // idempotent
  if (trip.status === 'closed') throw conflict('Trip is already closed');
  if (trip.status !== 'active' && trip.status !== 'returning') {
    throw conflict('Only an active or returning trip can be canceled');
  }

  const now = new Date();
  let releasedCount = 0;
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const unresolved = trip.stops.filter(
        (stop) => stop.status === 'pending' || stop.status === 'skipped',
      );
      for (const stop of unresolved) {
        // Tolerate inconsistent order state: release whatever is still
        // assigned; orders already delivered/returned through other flows
        // are untouched.
        const released = await ordersCollection(db).updateOne(
          { _id: stop.orderId, state: 'assigned', tripId: trip._id },
          {
            $set: { state: 'open' as const, updatedAt: now, updatedBy: actor.device },
            $unset: { tripId: '' },
            $inc: { version: 1 },
          },
          { session },
        );
        if (released.modifiedCount > 0) {
          releasedCount += 1;
          await writeAudit(
            db,
            actor,
            {
              action: 'order.releaseFromCanceledTrip',
              entityType: 'order',
              entityId: stop.orderId.toString(),
              changedFields: ['state', 'tripId'],
            },
            session,
          );
        }
      }
      const stops = trip.stops.map((stop) =>
        stop.status === 'pending' || stop.status === 'skipped'
          ? {
              ...stop,
              status: 'canceled' as const,
              completedAt: now,
              exceptionReason: input.reason?.trim() || 'Chuyến giao đã hủy',
            }
          : stop,
      );
      const tripUpdate = await tripsCollection(db).updateOne(
        { _id: trip._id, version: input.expectedVersion },
        {
          $set: {
            status: 'canceled' as const,
            stops,
            endedAt: now,
            updatedAt: now,
            cancelReason: input.reason?.trim() || undefined,
          },
          $unset: { activeKey: '' },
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
  return { releasedCount };
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export async function listTripsForDate(businessDate: string) {
  const db = await getDb();
  return tripsCollection(db)
    .find({ businessDate, deletedAt: { $exists: false } })
    .sort({ createdAt: -1 })
    .toArray();
}

/** Payment events collected during a trip (tagged with tripId at stops). */
export async function listTripPayments(tripIdInput: unknown) {
  const tripId = objectIdSchema.parse(tripIdInput);
  const db = await getDb();
  return db
    .collection<PaymentEventDocument>('paymentEvents')
    .find({ tripId: new ObjectId(tripId) })
    .sort({ receivedAt: 1 })
    .toArray();
}

export { netPaymentCents };

// ---------------------------------------------------------------------------
// Trip deletion — soft, restorable, separate from order deletion
// ---------------------------------------------------------------------------

/**
 * Soft-delete a completed or canceled trip. Never touches the trip's orders,
 * delivery statuses, or payment events — the trip document is preserved with
 * all internal references; it is only removed from normal trip history.
 * Active/returning trips must be canceled or ended first. Idempotent.
 */
export async function deleteTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const db = await getDb();
  const trips = await tripsCollection(db)
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray();
  if (trips.length !== ids.length) throw notFound('Some trips were not found');
  const live = trips.filter((trip) => trip.status === 'active' || trip.status === 'returning');
  if (live.length > 0) {
    throw conflict('Active trips must be canceled or ended before deletion');
  }
  const now = new Date();
  let deletedCount = 0;
  for (const trip of trips) {
    if (trip.deletedAt) continue; // idempotent no-op
    const result = await tripsCollection(db).updateOne(
      { _id: trip._id, deletedAt: { $exists: false } },
      {
        $set: { deletedAt: now, deletedBy: actor.device, updatedAt: now },
        $inc: { version: 1 },
      },
    );
    if (result.modifiedCount > 0) {
      deletedCount += 1;
      await writeAudit(db, actor, {
        action: 'trip.delete',
        entityType: 'trip',
        entityId: trip._id.toString(),
        changedFields: ['deletedAt'],
      });
    }
  }
  return { deletedCount };
}

/** Restore soft-deleted trips to trip history. Idempotent. */
export async function restoreTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const db = await getDb();
  const trips = await tripsCollection(db)
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray();
  if (trips.length !== ids.length) throw notFound('Some trips were not found');
  const now = new Date();
  let restoredCount = 0;
  for (const trip of trips) {
    if (!trip.deletedAt) continue; // idempotent no-op
    const result = await tripsCollection(db).updateOne(
      { _id: trip._id, deletedAt: { $exists: true } },
      {
        $unset: { deletedAt: '', deletedBy: '' },
        $set: { updatedAt: now },
        $inc: { version: 1 },
      },
    );
    if (result.modifiedCount > 0) {
      restoredCount += 1;
      await writeAudit(db, actor, {
        action: 'trip.restore',
        entityType: 'trip',
        entityId: trip._id.toString(),
        changedFields: ['deletedAt'],
      });
    }
  }
  return { restoredCount };
}

/**
 * Permanently destroy soft-deleted trips. Only trips already in the trash
 * can be permanently deleted. Orders, delivery statuses, payment events, and
 * audit history are never touched — order documents keep their historical
 * tripId reference, which simply no longer resolves.
 */
export async function permanentDeleteTrips(actor: Session, rawIds: unknown) {
  const ids = z.array(objectIdSchema).min(1).max(100).parse(rawIds);
  const client = await getMongoClientPromise();
  const db = await getDb();
  const trips = await tripsCollection(db)
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray();
  if (trips.length !== ids.length) throw notFound('Some trips were not found');
  const notInTrash = trips.filter((trip) => !trip.deletedAt);
  if (notInTrash.length > 0) {
    throw conflict('Only trips already in the trash can be permanently deleted');
  }
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      for (const trip of trips) {
        await tripsCollection(db).deleteOne({ _id: trip._id }, { session });
        await writeAudit(
          db,
          actor,
          {
            action: 'trip.permanentDelete',
            entityType: 'trip',
            entityId: trip._id.toString(),
            changedFields: [],
          },
          session,
        );
      }
    });
  } finally {
    await session.endSession();
  }
  return { deletedCount: trips.length };
}

/** Deleted trips for the trash view. */
export async function listDeletedTrips(limit = 100) {
  const db = await getDb();
  return tripsCollection(db)
    .find({ deletedAt: { $exists: true } })
    .sort({ deletedAt: -1 })
    .limit(Math.min(limit, 200))
    .toArray();
}
