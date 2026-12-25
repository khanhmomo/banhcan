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
  /** Test-order classification. Never set automatically on existing records;
   * excluded from business reports by default. */
  isTest?: boolean;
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

export type TripDocument = {
  _id: ObjectId;
  device: string;
  businessDate: string;
  status: 'planning' | 'active' | 'returning' | 'closed';
  activeKey?: string;
  stops: unknown[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
};
