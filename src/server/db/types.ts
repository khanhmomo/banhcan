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

export type ProductSku = 'TRAY' | 'INDIVIDUAL';

export type ProductDocument = {
  _id: ObjectId;
  sku: ProductSku;
  name: string;
  defaultPriceCents: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ProteinOption = 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
export type KitchenState = 'pending' | 'prepared' | 'packed';
export type Fulfillment = 'delivery' | 'pickup';
export type OrderState = 'open' | 'assigned' | 'delivered' | 'picked_up' | 'canceled';
export type PaymentMethod = 'cash' | 'zelle' | 'venmo' | 'other';

export type OrderItemDocument = {
  itemId: string;
  productSku: ProductSku;
  productName: string;
  unitPriceCents: number;
  proteinOption: ProteinOption;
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
  kind: 'receipt' | 'refund';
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

export type TripStopStatus = 'pending' | 'delivered' | 'skipped' | 'returned' | 'canceled';

/**
 * Immutable per-stop snapshot captured when the trip starts. The order
 * remains the source of truth for payment state (queried live); everything
 * the driver needs offline-ish is snapshot here.
 */
export type TripStop = {
  stopId: string;
  orderId: ObjectId;
  sequence: number;
  status: TripStopStatus;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  addressText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  unit?: string;
  deliveryInstructions: string;
  itemsSummary: {
    trays: number;
    individuals: number;
    allergyNotes: string[];
    customNotes: string[];
  };
  totalCents: number;
  /** Net payments confirmed before departure — distinguishes pre-trip
   * collections from money collected during the trip. */
  paidAtStartCents?: number;
  requestedWindow?: { startLocal: string; endLocal: string };
  completedAt?: Date;
  completionIdempotencyKey?: string;
  exceptionType?:
    | 'customer_unavailable'
    | 'incorrect_address'
    | 'skipped'
    | 'returned'
    | 'orderDeleted'
    | 'tripCanceled';
  exceptionReason?: string;
  /** Seconds of travel time estimated to reach this stop, when optimized. */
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
