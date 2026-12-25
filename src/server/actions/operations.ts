'use server';

import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';

import { requireActor } from '@/server/auth/session';
import { createCustomer, updateCustomer } from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { setKitchenUnitState } from '@/server/services/kitchen';
import {
  cancelOrder,
  createOrder,
  duplicateOrder,
  updateOrder,
} from '@/server/services/orders';
import { recordPayment, recordRefund } from '@/server/services/payments';

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

function toErrorResult(error: unknown): ActionResult {
  if (error instanceof ServiceError || error instanceof ZodError) {
    const message =
      error instanceof ZodError
        ? (error.issues[0]?.message ?? 'Invalid input')
        : error.message;
    return { ok: false, error: message };
  }
  if (error instanceof Error && error.message.includes('MongoDB is not configured')) {
    return { ok: false, error: 'Database is not configured. Contact the owner.' };
  }
  return { ok: false, error: 'Something went wrong. Please retry.' };
}

function refresh() {
  revalidatePath('/', 'layout');
}

export async function createCustomerAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    const id = await createCustomer(actor, input);
    refresh();
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateCustomerAction(
  customerId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    await updateCustomer(actor, customerId, input);
    refresh();
    return { ok: true, id: customerId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    const id = await createOrder(actor, input);
    refresh();
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateOrderAction(orderId: string, input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    await updateOrder(actor, orderId, input);
    refresh();
    return { ok: true, id: orderId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function cancelOrderAction(
  orderId: string,
  expectedVersion: number,
  reason: string,
): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    await cancelOrder(actor, orderId, { expectedVersion, reason });
    refresh();
    return { ok: true, id: orderId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function duplicateOrderAction(
  orderId: string,
  targetDate?: string,
): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    const id = await duplicateOrder(actor, orderId, targetDate);
    refresh();
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordPaymentAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator', 'driver']);
    const result = await recordPayment(actor, input);
    refresh();
    return { ok: true, id: result.payment._id.toString() };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordRefundAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner']);
    const result = await recordRefund(actor, input);
    refresh();
    return { ok: true, id: result.payment._id.toString() };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function setKitchenUnitStateAction(
  orderId: string,
  itemId: string,
  target: string,
): Promise<ActionResult> {
  try {
    const actor = await requireActor(['owner', 'operator']);
    await setKitchenUnitState(actor, orderId, itemId, target);
    refresh();
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function searchCustomersAction(query: string) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
  if (!actor) return [];
  const { listCustomers } = await import('@/server/services/customers');
  const { customerDto } = await import('@/server/dto');
  const customers = await listCustomers(query, 12);
  return customers.map(customerDto);
}
