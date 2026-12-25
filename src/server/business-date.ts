import { businessDate, isBusinessDate } from '@/domain/operations';

export function todayBusinessDate() {
  return businessDate(new Date().toISOString());
}

export function resolveBusinessDateParam(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && isBusinessDate(raw) ? raw : todayBusinessDate();
}
