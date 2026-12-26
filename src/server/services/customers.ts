import 'server-only';

import { ObjectId, type Collection, type Filter } from 'mongodb';

import type { Session } from '@/server/session';
import { getDb } from '@/server/db/mongo';
import type { CustomerDocument } from '@/server/db/types';
import { conflict, notFound, ServiceError } from '@/server/services/errors';
import { writeAudit } from '@/server/services/audit';
import {
  customerInputSchema,
  normalizePhone,
  normalizeSearchText,
  objectIdSchema,
  updateCustomerInputSchema,
} from '@/server/services/validation';

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function customers(): Promise<Collection<CustomerDocument>> {
  return (await getDb()).collection<CustomerDocument>('customers');
}

function prepareCustomerInput(input: unknown) {
  const parsed = customerInputSchema.parse(input);
  const phoneE164 = normalizePhone(parsed.phone);
  return {
    displayName: parsed.displayName,
    phoneE164,
    searchNormalized: `${normalizeSearchText(parsed.displayName)} ${phoneE164.replace(/\D/g, '')}`,
    savedAddresses: parsed.savedAddresses.map((address) => ({
      ...address,
      id: address.id || crypto.randomUUID(),
      unit: address.unit || undefined,
      notes: address.notes || undefined,
    })),
  };
}

export async function createCustomer(actor: Session, input: unknown) {
  const prepared = prepareCustomerInput(input);
  const db = await getDb();
  const now = new Date();
  const document: Omit<CustomerDocument, '_id'> = {
    ...prepared,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  const result = await (await customers()).insertOne(document as CustomerDocument);
  await writeAudit(db, actor, {
    action: 'customer.create',
    entityType: 'customer',
    entityId: result.insertedId.toString(),
    changedFields: ['displayName', 'phoneE164', 'savedAddresses'],
  });
  return result.insertedId.toString();
}

export async function updateCustomer(actor: Session, customerIdInput: unknown, input: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const parsed = updateCustomerInputSchema.parse(input);
  const prepared = prepareCustomerInput(parsed);
  const now = new Date();
  const result = await (
    await customers()
  ).updateOne(
    { _id: new ObjectId(customerId), version: parsed.expectedVersion },
    { $set: { ...prepared, updatedAt: now }, $inc: { version: 1 } },
  );
  if (result.matchedCount === 0) {
    const exists = await (
      await customers()
    ).findOne({ _id: new ObjectId(customerId) }, { projection: { _id: 1 } });
    throw exists
      ? conflict('Customer was changed by someone else. Refresh before saving.')
      : notFound('Customer not found');
  }
  await writeAudit(await getDb(), actor, {
    action: 'customer.update',
    entityType: 'customer',
    entityId: customerId,
    changedFields: ['displayName', 'phoneE164', 'savedAddresses'],
  });
}

export async function listCustomers(query = '', limit = 50) {
  const normalized = normalizeSearchText(query);
  const digits = query.replace(/\D/g, '');
  const filter: Filter<CustomerDocument> = query.trim()
    ? {
        deletedAt: { $exists: false },
        $or: [
          { searchNormalized: { $regex: escapeRegExp(normalized), $options: 'i' } },
          ...(digits ? [{ phoneE164: { $regex: escapeRegExp(digits) } }] : []),
        ],
      }
    : { deletedAt: { $exists: false } };
  return (await customers())
    .find(filter)
    .sort({ displayName: 1 })
    .limit(Math.min(limit, 100))
    .toArray();
}

export async function getCustomer(customerIdInput: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const customer = await (await customers()).findOne({ _id: new ObjectId(customerId) });
  if (!customer) throw notFound('Customer not found');
  return customer;
}

export async function requireCustomer(customerId: ObjectId) {
  const customer = await (await customers()).findOne({ _id: customerId });
  if (!customer || customer.deletedAt) throw new ServiceError('Customer not found', 'not_found');
  return customer;
}

/**
 * Recoverably soft-delete a customer. The customer disappears from search,
 * the customer list, and order creation — but their orders are unaffected:
 * every order carries a customer snapshot, so kitchen, delivery, payment and
 * reporting flows continue untouched. Idempotent. Restore from the trash.
 */
export async function deleteCustomer(actor: Session, customerIdInput: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const customer = await (await customers()).findOne({ _id: new ObjectId(customerId) });
  if (!customer) throw notFound('Customer not found');
  if (customer.deletedAt) return { deleted: false }; // idempotent no-op
  const now = new Date();
  await (
    await customers()
  ).updateOne(
    { _id: customer._id, deletedAt: { $exists: false } },
    { $set: { deletedAt: now, deletedBy: actor.device, updatedAt: now }, $inc: { version: 1 } },
  );
  await writeAudit(await getDb(), actor, {
    action: 'customer.delete',
    entityType: 'customer',
    entityId: customerId,
    changedFields: ['deletedAt'],
  });
  return { deleted: true };
}

/** Restore a soft-deleted customer. Idempotent. */
export async function restoreCustomer(actor: Session, customerIdInput: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const customer = await (await customers()).findOne({ _id: new ObjectId(customerId) });
  if (!customer) throw notFound('Customer not found');
  if (!customer.deletedAt) return { restored: false }; // idempotent no-op
  const now = new Date();
  await (
    await customers()
  ).updateOne(
    { _id: customer._id, deletedAt: { $exists: true } },
    { $unset: { deletedAt: '', deletedBy: '' }, $set: { updatedAt: now }, $inc: { version: 1 } },
  );
  await writeAudit(await getDb(), actor, {
    action: 'customer.restore',
    entityType: 'customer',
    entityId: customerId,
    changedFields: ['deletedAt'],
  });
  return { restored: true };
}

/**
 * Permanently destroy a soft-deleted customer. Only customers already in the
 * trash can be permanently deleted. Orders keep their embedded customer
 * snapshots, so order history, payments and reporting are unaffected.
 */
export async function permanentDeleteCustomer(actor: Session, customerIdInput: unknown) {
  const customerId = objectIdSchema.parse(customerIdInput);
  const customer = await (await customers()).findOne({ _id: new ObjectId(customerId) });
  if (!customer) throw notFound('Customer not found');
  if (!customer.deletedAt) {
    throw conflict('Only customers already in the trash can be permanently deleted');
  }
  await (await customers()).deleteOne({ _id: customer._id });
  await writeAudit(await getDb(), actor, {
    action: 'customer.permanentDelete',
    entityType: 'customer',
    entityId: customerId,
    changedFields: [],
  });
  return { deleted: true };
}

/** Trash contents: soft-deleted customers, most recently deleted first. */
export async function listDeletedCustomers(limit = 100) {
  return (await customers())
    .find({ deletedAt: { $exists: true } })
    .sort({ deletedAt: -1 })
    .limit(Math.min(limit, 500))
    .toArray();
}
