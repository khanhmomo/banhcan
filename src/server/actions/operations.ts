'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { ZodError } from 'zod';

import { translateError } from '@/lib/error-vi';
import { requireSession } from '@/server/session';
import {
  createCustomer,
  deleteCustomer,
  permanentDeleteCustomer,
  restoreCustomer,
  updateCustomer,
} from '@/server/services/customers';
import { ServiceError } from '@/server/services/errors';
import { setKitchenUnitState } from '@/server/services/kitchen';
import {
  adoptSavedLocation,
  cancelOrder,
  createOrder,
  duplicateOrder,
  resolveOrderLocation,
  updateOrder,
} from '@/server/services/orders';
import {
  archiveLocation,
  createLocation,
  unarchiveLocation,
  updateLocation,
} from '@/server/services/locations';
import { correctTip, recordPayment, recordRefund, recordTip } from '@/server/services/payments';
import { completePickupOrder } from '@/server/services/pickup';
import {
  completeStopOrder,
  deferStopOrders,
  cancelTrip,
  deleteTrips,
  restoreTrips,
  permanentDeleteTrips,
  listDeletedTrips,
  endTrip,
  planTrip,
  releaseReturnedOrder,
  reorderStops,
  reoptimizeTrip,
  returnStopOrder,
  startTrip,
} from '@/server/services/trips';
import { setDeliveryOrigin } from '@/server/services/settings';
import { bumpRevisions, type OpsTopic } from '@/server/realtime';
import {
  deleteOrders,
  exportBackup,
  permanentDeleteOrders,
  previewDeleteOrders,
  restoreOrders,
} from '@/server/services/deletion';

export type ActionResult = { ok: true; id?: string } | { ok: false; error: string };

function toErrorResult(error: unknown): ActionResult {
  if (error instanceof ServiceError || error instanceof ZodError) {
    const message =
      error instanceof ZodError ? (error.issues[0]?.message ?? 'Invalid input') : error.message;
    return { ok: false, error: translateError(message) };
  }
  if (error instanceof Error && error.message.includes('MongoDB is not configured')) {
    return { ok: false, error: translateError('Database is not configured. Contact the owner.') };
  }
  return { ok: false, error: translateError('Something went wrong. Please retry.') };
}

function refresh(...topics: OpsTopic[]) {
  revalidatePath('/', 'layout');
  // Revision bump runs in after() so the mutation response returns
  // immediately while serverless execution stays alive until the write
  // completes — polling devices observe the change on their next cycle.
  const unique = [...new Set(topics.length ? topics : (['orders'] as OpsTopic[]))];
  after(async () => {
    await bumpRevisions(unique);
  });
}

export async function createCustomerAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const id = await createCustomer(actor, input);
    refresh('customers');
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
    const actor = await requireSession();
    await updateCustomer(actor, customerId, input);
    refresh('customers');
    return { ok: true, id: customerId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function deleteCustomerAction(customerId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await deleteCustomer(actor, customerId);
    refresh('customers');
    return { ok: true, id: customerId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function restoreCustomerAction(customerId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await restoreCustomer(actor, customerId);
    refresh('customers');
    return { ok: true, id: customerId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function permanentDeleteCustomerAction(customerId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await permanentDeleteCustomer(actor, customerId);
    refresh('customers');
    return { ok: true, id: customerId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const id = await createOrder(actor, input);
    refresh('orders');
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateOrderAction(orderId: string, input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await updateOrder(actor, orderId, input);
    refresh('orders');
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
    const actor = await requireSession();
    await cancelOrder(actor, orderId, { expectedVersion, reason });
    refresh('orders');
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
    const actor = await requireSession();
    const id = await duplicateOrder(actor, orderId, targetDate);
    refresh('orders');
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordPaymentAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const result = await recordPayment(actor, input);
    refresh('payments');
    return { ok: true, id: result.payment._id.toString() };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordRefundAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const result = await recordRefund(actor, input);
    refresh('payments');
    return { ok: true, id: result.payment._id.toString() };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function recordTipAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const result = await recordTip(actor, input);
    refresh('payments');
    return { ok: true, id: result.payment._id.toString() };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function correctTipAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await correctTip(actor, input);
    refresh('payments');
    return { ok: true };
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
    const actor = await requireSession();
    await setKitchenUnitState(actor, orderId, itemId, target);
    refresh('kitchen');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function searchCustomersAction(query: string) {
  await requireSession();
  const { listCustomers } = await import('@/server/services/customers');
  const { customerDto } = await import('@/server/dto');
  const customers = await listCustomers(query, 12);
  return customers.map(customerDto);
}

export async function resolveOrderLocationAction(
  orderId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await resolveOrderLocation(actor, orderId, input);
    refresh('orders');
    return { ok: true, id: orderId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function adoptSavedLocationAction(
  orderId: string,
  expectedVersion: number,
): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await adoptSavedLocation(actor, orderId, { expectedVersion });
    refresh('orders');
    return { ok: true, id: orderId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function createLocationAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const id = await createLocation(actor, input);
    refresh('locations');
    return { ok: true, id };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function updateLocationAction(
  locationId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await updateLocation(actor, locationId, input);
    refresh('locations');
    return { ok: true, id: locationId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function archiveLocationAction(locationId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await archiveLocation(actor, locationId);
    refresh('locations');
    return { ok: true, id: locationId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function unarchiveLocationAction(locationId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await unarchiveLocation(actor, locationId);
    refresh('locations');
    return { ok: true, id: locationId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function deleteOrdersAction(orderIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await deleteOrders(actor, orderIds);
    refresh('orders');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function previewDeleteOrdersAction(orderIds: string[]) {
  await requireSession();
  return previewDeleteOrders(orderIds);
}

export async function restoreOrdersAction(orderIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await restoreOrders(actor, orderIds);
    refresh('orders');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function permanentDeleteOrdersAction(orderIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await permanentDeleteOrders(actor, orderIds);
    refresh('orders');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function exportBackupAction(): Promise<string> {
  await requireSession();
  const backup = await exportBackup();
  return JSON.stringify(backup);
}

export async function setDeliveryOriginAction(
  input: unknown,
): Promise<ActionResult & { verified?: boolean }> {
  try {
    const actor = await requireSession();
    const outcome = await setDeliveryOrigin(actor, input);
    refresh('settings');
    return { ok: true, verified: outcome?.verified };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function planTripAction(input: unknown) {
  try {
    const actor = await requireSession();
    const proposal = await planTrip(actor, input);
    return { ok: true as const, proposal };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function startTripAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    const result = await startTrip(actor, input);
    refresh('trips');
    return { ok: true, id: result.tripId };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function completeStopOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await completeStopOrder(actor, input);
    refresh('trips', 'payments');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function completePickupOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await completePickupOrder(actor, input);
    refresh('orders', 'payments');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function deferStopOrdersAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await deferStopOrders(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function returnStopOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await returnStopOrder(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function releaseReturnedOrderAction(orderId: string): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await releaseReturnedOrder(actor, orderId);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function reorderStopsAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await reorderStops(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function reoptimizeTripAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await reoptimizeTrip(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function cancelTripAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await cancelTrip(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function endTripAction(input: unknown): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await endTrip(actor, input);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function deleteTripsAction(tripIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await deleteTrips(actor, tripIds);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function restoreTripsAction(tripIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await restoreTrips(actor, tripIds);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function permanentDeleteTripsAction(tripIds: string[]): Promise<ActionResult> {
  try {
    const actor = await requireSession();
    await permanentDeleteTrips(actor, tripIds);
    refresh('trips');
    return { ok: true };
  } catch (error) {
    return toErrorResult(error);
  }
}

export async function listDeletedTripsAction() {
  await requireSession();
  return listDeletedTrips();
}
