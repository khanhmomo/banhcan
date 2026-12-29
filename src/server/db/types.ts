import type { ObjectId } from 'mongodb';

export type CustomerAddress = {
  id: string;
  label: string;
  line1: string;
  unit?: string;
  city: string;
  state: string;
  postalCode: string;
  notes?: string;
};

export type CustomerDocument = {
  _id: ObjectId;
  displayName: string;
  phoneE164: string;
  searchNormalized: string;
  savedAddresses: CustomerAddress[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
  deletedBy?: string;
};

// Active menu products use stable sku identifiers. CUSTOM marks ad-hoc
// order lines whose name/price snapshot comes from user input, never the
// catalog. TRAY/INDIVIDUAL are legacy skus: they remain purely so historical
// orders keep rendering correctly — no new order may use them.
export type ProductSku =
  | 'STANDARD'
  | 'TOM_ONLY'
  | 'BO_ONLY'
  | 'PARTY_TRAY'
  | 'FLAN'
  | 'CUSTOM'
  | 'TRAY'
  | 'INDIVIDUAL';

export type ProductDocument = {
  _id: ObjectId;
  sku: ProductSku;
  name: string;
  defaultPriceCents: number;
  /** Display/preparation unit snapshot for countable products (e.g. cái). */
  unitLabel?: string;
  description?: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ProteinOption = 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
export type KitchenState = 'pending' | 'prepared' | 'packed';
export type Fulfillment = 'delivery' | 'pickup';
export type OrderState = 'open' | 'assigned' | 'delivered' | 'picked_up' | 'canceled';
// Only cash and zelle are accepted for new transactions. venmo/other remain
// in the type solely because historical records use them — they must keep
// rendering correctly forever without conversion or deletion.
export type PaymentMethod = 'cash' | 'zelle' | 'venmo' | 'other';
/** Methods accepted for any new payment, refund, or tip. */
export type ActivePaymentMethod = 'cash' | 'zelle';

export type OrderItemDocument = {
  itemId: string;
  productSku: ProductSku;
  productName: string;
  unitPriceCents: number;
  // Line quantity. Optional in the type because legacy documents predate the
  // field — always read through itemQuantity(), never directly.
  quantity?: number;
  /** Countable unit snapshot (for example cái for Bánh flan). */
  unitLabel?: string;
  /** Free promotional units earned by this line. For FLAN, quantity remains
   * the paid quantity; this value is calculated server-side across all flan
   * lines in the order and then snapshotted. */
  promotionFreeQuantity?: number;
  /** Physical units to prepare/pack: paid quantity plus promotional units.
   * Snapshotted so future menu or promotion changes never alter history. */
  fulfillmentQuantity?: number;
  // Legacy per-portion protein customization. New menu products have fixed
  // compositions, so this is absent on modern items; kept optional purely for
  // historical rendering.
  proteinOption?: ProteinOption;
  note: string;
  allergyFlag: boolean;
  kitchenState: KitchenState;
  preparedAt?: Date;
  preparedBy?: string;
  packedAt?: Date;
  packedBy?: string;
};

export type CustomerSnapshot = {
  displayName: string;
  phoneE164: string;
};

export type AddressSnapshot = Omit<CustomerAddress, 'id'>;

export type LocationResolution = 'saved' | 'link' | 'street' | 'unresolved';

/**
 * Point-in-time location capture embedded in an order. The original
 * user-entered text is always preserved; verification metadata is added
 * as the location gets resolved. Never mutated by Address Book updates.
 */
export type LocationSnapshot = {
  text: string;
  locationId?: ObjectId;
  resolution: LocationResolution;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  verified: boolean;
  unit?: string;
  resolvedAt?: Date;
};

export type LocationVerification = 'unverified' | 'manual' | 'verified';

export type LocationDocument = {
  _id: ObjectId;
  displayName: string;
  aliases: string[];
  normalizedNames: string[];
  originalText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  verification: LocationVerification;
  deliveryInstructions?: string;
  archivedAt?: Date;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type RequestedWindow = {
  startUtc: Date;
  endUtc: Date;
  startLocal: string;
  endLocal: string;
};

/** Scheduled delivery time as HH:mm in the business timezone. */
export type DeliveryTimeLocal = string;

export type OrderDocument = {
  _id: ObjectId;
  orderNumber: string;
  creationIdempotencyKey?: string;
  businessDate: string;
  customerId: ObjectId;
  customerSnapshot: CustomerSnapshot;
  fulfillment: Fulfillment;
  addressSnapshot?: AddressSnapshot;
  locationSnapshot?: LocationSnapshot;
  requestedWindow?: RequestedWindow;
  deliveryTimeLocal?: DeliveryTimeLocal;
  deliveryInstructions: string;
  customerNotes: string;
  items: OrderItemDocument[];
  feeCents: number;
  discountCents: number;
  currency: 'USD';
  state: OrderState;
  tripId?: ObjectId;
  version: number;
  paymentLedgerVersion: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
  fulfilledAt?: Date;
  /** Idempotency key of the pickup completion that fulfilled this order —
   * replays of the same logical completion are recognized instead of
   * rejected. */
  pickupIdempotencyKey?: string;
  canceledAt?: Date;
  cancellationReason?: string;
  /** Soft deletion — recoverable through the trash. Payment events and audit
   * history are always preserved; operational views and reports exclude
   * deleted orders. */
  deletedAt?: Date;
  deletedBy?: string;
  /** Set when a trip returns this order undelivered. Excluded from trip
   * eligibility until explicitly released back to the ready queue after
   * kitchen review. */
  deliveryReturn?: { reason: string; at: Date; tripId: ObjectId };
};

export type PaymentEventDocument = {
  _id: ObjectId;
  idempotencyKey: string;
  orderId: ObjectId;
  tripId?: ObjectId;
  /** Tips are payment events with their own kinds so they never touch order
   * balance arithmetic: receipt/refund are the only kinds that count toward
   * what a customer owes. tip_reversal corrects an incorrectly recorded tip
   * (references reversesId) — append-only, nothing is ever edited in place. */
  kind: 'receipt' | 'refund' | 'tip' | 'tip_reversal';
  cents: number;
  method: PaymentMethod;
  receivedAt: Date;
  recordedBy: string;
  note?: string;
  reason?: string;
  reversesId?: ObjectId;
  createdAt: Date;
};

export type AuditEventDocument = {
  _id: ObjectId;
  actor: string;
  action: string;
  entityType: 'customer' | 'product' | 'order' | 'paymentEvent' | 'trip' | 'settings' | 'location';
  entityId: string;
  timestamp: Date;
  changedFields: string[];
  requestId?: string;
};

export type CounterDocument = {
  _id: string;
  sequence: number;
};

export type TripStopOrderStatus = 'pending' | 'delivered' | 'deferred' | 'returned' | 'canceled';

/**
 * One order inside a delivery stop. Delivery status is independent of
 * payment status: 'delivered' with outcome 'delivered_unpaid' means the
 * food changed hands while money is still owed — confirmable later, even
 * after the trip closes. 'deferred' preserves the historical record that
 * the order was assigned to this stop while the order itself is released
 * back to the delivery queue for a future trip.
 */
export type TripStopOrder = {
  orderId: ObjectId;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  unit?: string;
  deliveryInstructions: string;
  itemsSummary: {
    // New trips store per-product lines; legacy trips store trays/individuals
    // counts. Both optional shapes are immutable history — readers must
    // tolerate either.
    lines?: Array<{
      name: string;
      quantity: number;
      paidQuantity?: number;
      freeQuantity?: number;
      unitLabel?: string;
    }>;
    unitCount?: number;
    trays?: number;
    individuals?: number;
    allergyNotes: string[];
    customNotes: string[];
  };
  totalCents: number;
  /** Net payments confirmed before departure — distinguishes pre-trip
   * collections from money collected during the trip. */
  paidAtStartCents?: number;
  requestedWindow?: { startLocal: string; endLocal: string };
  deliveryTimeLocal?: string;
  status: TripStopOrderStatus;
  outcome?: 'delivered_paid' | 'delivered_unpaid';
  completedAt?: Date;
  completionIdempotencyKey?: string;
  exceptionType?:
    | 'customer_unavailable'
    | 'incorrect_address'
    | 'deferred'
    | 'returned'
    | 'orderDeleted'
    | 'tripCanceled';
  exceptionReason?: string;
};

/**
 * A delivery stop: one physical location serving one or more orders.
 * Multiple customers sharing a pickup point (e.g. Chợ Tân Bình) form a
 * single stop — the driver processes their orders in any order of arrival.
 * Location identity never relies on raw address text alone: verified place
 * IDs win, then coordinates, then normalized formatted/original text.
 */
export type TripStop = {
  stopId: string;
  sequence: number;
  /** Stable grouping identity computed at trip creation. */
  locationKey: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  orders: TripStopOrder[];
  /** Travel estimate to reach this stop, when optimized. */
  legDistanceMeters?: number | null;
  legDurationSeconds?: number | null;
};

export type TripDocument = {
  _id: ObjectId;
  tripNumber: string;
  device: string;
  businessDate: string;
  status: 'active' | 'returning' | 'closed' | 'canceled';
  /** Constant 'active' while active/returning — partial unique index
   * enforces one active trip globally. Cleared when closed. */
  activeKey?: string;
  /** Legacy field — test/real classification removed. New trips omit it. */
  isTest?: boolean;
  deletedAt?: Date;
  deletedBy?: string;
  cancelReason?: string;
  originSnapshot: {
    text: string;
    formattedAddress?: string;
    lat?: number;
    lng?: number;
    placeId?: string;
    googleMapsUrl?: string;
  };
  stops: TripStop[];
  routeMetadata: {
    provider: string;
    optimized: boolean;
    generatedAt: Date;
    totalDistanceMeters: number | null;
    totalDurationSeconds: number | null;
    polyline?: string;
    manualOverride: boolean;
  };
  creationIdempotencyKey?: string;
  version: number;
  startedAt: Date;
  returnedAt?: Date;
  endedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type DeliveryOriginSetting = {
  _id: string;
  text: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  updatedAt: Date;
  updatedBy: string;
};
