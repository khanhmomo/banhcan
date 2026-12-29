import 'server-only';

import type {
  CustomerDocument,
  LocationDocument,
  OrderDocument,
  PaymentEventDocument,
  ProductDocument,
} from '@/server/db/types';

export type CustomerDto = {
  id: string;
  displayName: string;
  phoneE164: string;
  savedAddresses: {
    id: string;
    label: string;
    line1: string;
    unit: string;
    city: string;
    state: string;
    postalCode: string;
    notes: string;
  }[];
  version: number;
  createdAt: string;
  updatedAt: string;
};

export function customerDto(customer: CustomerDocument): CustomerDto {
  return {
    id: customer._id.toString(),
    displayName: customer.displayName,
    phoneE164: customer.phoneE164,
    savedAddresses: customer.savedAddresses.map((address) => ({
      id: address.id,
      label: address.label,
      line1: address.line1,
      unit: address.unit ?? '',
      city: address.city,
      state: address.state,
      postalCode: address.postalCode,
      notes: address.notes ?? '',
    })),
    version: customer.version,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

export type OrderItemDto = {
  itemId: string;
  productSku: 'STANDARD' | 'TOM_ONLY' | 'BO_ONLY' | 'PARTY_TRAY' | 'FLAN' | 'CUSTOM' | 'TRAY' | 'INDIVIDUAL';
  productName: string;
  unitPriceCents: number;
  quantity: number;
  unitLabel?: string;
  promotionFreeQuantity?: number;
  fulfillmentQuantity?: number;
  proteinOption?: 'regular' | 'beef_only' | 'no_shrimp' | 'custom';
  note: string;
  allergyFlag: boolean;
  kitchenState: 'pending' | 'prepared' | 'packed';
  preparedAt?: string;
  packedAt?: string;
};

export type OrderDto = {
  id: string;
  orderNumber: string;
  businessDate: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  fulfillment: 'delivery' | 'pickup';
  address?: {
    label: string;
    line1: string;
    unit: string;
    city: string;
    state: string;
    postalCode: string;
    notes: string;
  };
  location?: {
    text: string;
    locationId?: string;
    resolution: 'saved' | 'link' | 'street' | 'unresolved';
    formattedAddress?: string;
    googleMapsUrl?: string;
    placeId?: string;
    lat?: number;
    lng?: number;
    verified: boolean;
    unit?: string;
  };
  deliveryTimeLocal?: string;
  deliveryInstructions: string;
  customerNotes: string;
  items: OrderItemDto[];
  feeCents: number;
  discountCents: number;
  state: OrderDocument['state'];
  version: number;
  createdAt: string;
  canceledAt?: string;
  cancellationReason?: string;
};

export function orderDto(order: OrderDocument): OrderDto {
  return {
    id: order._id.toString(),
    orderNumber: order.orderNumber,
    businessDate: order.businessDate,
    customerId: order.customerId.toString(),
    customerName: order.customerSnapshot.displayName,
    customerPhone: order.customerSnapshot.phoneE164,
    fulfillment: order.fulfillment,
    address: order.addressSnapshot
      ? {
          label: order.addressSnapshot.label,
          line1: order.addressSnapshot.line1,
          unit: order.addressSnapshot.unit ?? '',
          city: order.addressSnapshot.city,
          state: order.addressSnapshot.state,
          postalCode: order.addressSnapshot.postalCode,
          notes: order.addressSnapshot.notes ?? '',
        }
      : undefined,
    location: order.locationSnapshot
      ? {
          text: order.locationSnapshot.text,
          locationId: order.locationSnapshot.locationId?.toString(),
          resolution: order.locationSnapshot.resolution,
          formattedAddress: order.locationSnapshot.formattedAddress,
          googleMapsUrl: order.locationSnapshot.googleMapsUrl,
          placeId: order.locationSnapshot.placeId,
          lat: order.locationSnapshot.lat,
          lng: order.locationSnapshot.lng,
          verified: order.locationSnapshot.verified,
          unit: order.locationSnapshot.unit,
        }
      : undefined,
    deliveryTimeLocal: order.deliveryTimeLocal ?? order.requestedWindow?.startLocal,
    deliveryInstructions: order.deliveryInstructions,
    customerNotes: order.customerNotes,
    items: order.items.map((item) => ({
      itemId: item.itemId,
      productSku: item.productSku,
      productName: item.productName,
      unitPriceCents: item.unitPriceCents,
      quantity: item.quantity ?? 1,
      unitLabel: item.unitLabel,
      promotionFreeQuantity: item.promotionFreeQuantity,
      fulfillmentQuantity: item.fulfillmentQuantity,
      proteinOption: item.proteinOption,
      note: item.note,
      allergyFlag: item.allergyFlag,
      kitchenState: item.kitchenState,
      preparedAt: item.preparedAt?.toISOString(),
      packedAt: item.packedAt?.toISOString(),
    })),
    feeCents: order.feeCents,
    discountCents: order.discountCents,
    state: order.state,
    version: order.version,
    createdAt: order.createdAt.toISOString(),
    canceledAt: order.canceledAt?.toISOString(),
    cancellationReason: order.cancellationReason,
  };
}

export type PaymentDto = {
  id: string;
  kind: 'receipt' | 'refund' | 'tip' | 'tip_reversal';
  cents: number;
  method: 'cash' | 'zelle' | 'venmo' | 'other';
  receivedAt: string;
  note: string;
  reason: string;
  reversesId?: string;
};

export function paymentDto(payment: PaymentEventDocument): PaymentDto {
  return {
    id: payment._id.toString(),
    kind: payment.kind,
    cents: payment.cents,
    method: payment.method,
    receivedAt: payment.receivedAt.toISOString(),
    note: payment.note ?? '',
    reason: payment.reason ?? '',
    reversesId: payment.reversesId?.toString(),
  };
}

export type ProductDto = {
  sku: 'STANDARD' | 'TOM_ONLY' | 'BO_ONLY' | 'PARTY_TRAY' | 'FLAN' | 'CUSTOM' | 'TRAY' | 'INDIVIDUAL';
  name: string;
  priceCents: number;
  unitLabel?: string;
};

export function productDto(product: ProductDocument): ProductDto {
  return {
    sku: product.sku,
    name: product.name,
    priceCents: product.defaultPriceCents,
    unitLabel: product.unitLabel,
  };
}

export type LocationDto = {
  id: string;
  displayName: string;
  aliases: string[];
  originalText: string;
  formattedAddress?: string;
  googleMapsUrl?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  verification: 'unverified' | 'manual' | 'verified';
  deliveryInstructions?: string;
  archivedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export function locationDto(location: LocationDocument): LocationDto {
  return {
    id: location._id.toString(),
    displayName: location.displayName,
    aliases: location.aliases,
    originalText: location.originalText,
    formattedAddress: location.formattedAddress,
    googleMapsUrl: location.googleMapsUrl,
    placeId: location.placeId,
    lat: location.lat,
    lng: location.lng,
    verification: location.verification,
    deliveryInstructions: location.deliveryInstructions,
    archivedAt: location.archivedAt?.toISOString(),
    version: location.version,
    createdAt: location.createdAt.toISOString(),
    updatedAt: location.updatedAt.toISOString(),
  };
}
