import { z } from 'zod';

import { isBusinessDate } from '@/domain/operations';

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const centsSchema = z.number().int().min(0).max(10_000_000);
export const positiveCentsSchema = z.number().int().min(1).max(10_000_000);

export function normalizePhone(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) throw new Error('Phone number is required');
  if (trimmed.startsWith('+')) {
    if (!/^\+[1-9]\d{7,14}$/.test(trimmed)) throw new Error('Enter a valid phone number');
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  throw new Error('Enter a 10-digit US phone number or full international format');
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const addressInputSchema = z.object({
  id: z.string().optional(),
  label: z.string().trim().min(1).max(60),
  line1: z.string().trim().min(1).max(160),
  unit: z.string().trim().max(40).optional().default(''),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(2).max(30),
  postalCode: z.string().trim().min(3).max(12),
  notes: z.string().trim().max(500).optional().default(''),
});

export const customerInputSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(32),
  savedAddresses: z.array(addressInputSchema).max(12).default([]),
});

export const updateCustomerInputSchema = customerInputSchema.extend({
  expectedVersion: z.number().int().min(1),
});

export const orderItemInputSchema = z
  .object({
    itemId: z.string().max(80).optional(),
    productSku: z.enum(['STANDARD', 'TOM_ONLY', 'BO_ONLY', 'PARTY_TRAY', 'CUSTOM', 'TRAY', 'INDIVIDUAL']),
    quantity: z.number().int().min(1).max(500).default(1),
    // Required for CUSTOM lines — the name/price snapshot comes from user
    // input and never enters the product catalog. Ignored otherwise.
    customName: z.string().trim().max(120).optional(),
    customPriceCents: centsSchema.optional(),
    // Legacy per-portion customization, round-tripped only for historical
    // items; modern menu products have fixed compositions.
    proteinOption: z.enum(['regular', 'beef_only', 'no_shrimp', 'custom']).optional(),
    note: z.string().trim().max(500).default(''),
    allergyFlag: z.boolean().default(false),
  })
  .superRefine((value, context) => {
    if (value.productSku === 'CUSTOM') {
      if (!value.customName) {
        context.addIssue({ code: 'custom', path: ['customName'], message: 'Custom items require a name' });
      }
      if (value.customPriceCents === undefined) {
        context.addIssue({ code: 'custom', path: ['customPriceCents'], message: 'Custom items require a unit price' });
      }
    }
  });

const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const orderInputSchema = z
  .object({
    customerId: objectIdSchema,
    creationIdempotencyKey: z.string().trim().min(8).max(120).optional(),
    businessDate: z.string().refine(isBusinessDate, 'Invalid business date'),
    fulfillment: z.enum(['delivery', 'pickup']),
    locationText: z.string().trim().max(500).default(''),
    locationId: objectIdSchema.optional(),
    unit: z.string().trim().max(120).default(''),
    requestedWindowStart: localTimeSchema.optional(),
    requestedWindowEnd: localTimeSchema.optional(),
    deliveryInstructions: z.string().trim().max(800).default(''),
    customerNotes: z.string().trim().max(800).default(''),
    items: z.array(orderItemInputSchema).min(1).max(100),
    feeCents: centsSchema.default(0),
    discountCents: centsSchema.default(0),
    deposit: z
      .object({
        amountCents: positiveCentsSchema,
        method: z.enum(['cash', 'zelle']),
        receivedAt: z.string().datetime().optional(),
        idempotencyKey: z.string().trim().min(8).max(120),
        note: z.string().trim().max(300).optional(),
      })
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.fulfillment === 'delivery' && !value.locationText && !value.locationId) {
      context.addIssue({
        code: 'custom',
        path: ['locationText'],
        message: 'Delivery requires a location',
      });
    }
    if (Boolean(value.requestedWindowStart) !== Boolean(value.requestedWindowEnd)) {
      context.addIssue({
        code: 'custom',
        path: ['requestedWindowStart'],
        message: 'Delivery window requires start and end times',
      });
    }
    if (
      value.requestedWindowStart &&
      value.requestedWindowEnd &&
      value.requestedWindowStart >= value.requestedWindowEnd
    ) {
      context.addIssue({
        code: 'custom',
        path: ['requestedWindowEnd'],
        message: 'Window end must be after start',
      });
    }
  });

export const updateOrderInputSchema = orderInputSchema.extend({
  expectedVersion: z.number().int().min(1),
});

export const paymentInputSchema = z.object({
  orderId: objectIdSchema,
  amountCents: positiveCentsSchema,
  method: z.enum(['cash', 'zelle']),
  receivedAt: z.string().datetime().optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
  note: z.string().trim().max(300).optional(),
});

export const tipInputSchema = z.object({
  orderId: objectIdSchema,
  amountCents: positiveCentsSchema,
  method: z.enum(['cash', 'zelle']),
  idempotencyKey: z.string().trim().min(8).max(120),
  note: z.string().trim().max(300).optional(),
});

export const correctTipInputSchema = z.object({
  tipId: objectIdSchema,
  reason: z.string().trim().min(3).max(300),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const refundInputSchema = z.object({
  orderId: objectIdSchema,
  amountCents: positiveCentsSchema,
  method: z.enum(['cash', 'zelle']),
  idempotencyKey: z.string().trim().min(8).max(120),
  reason: z.string().trim().min(3).max(300),
  reversesId: objectIdSchema,
});
