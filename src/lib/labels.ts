import { vi } from '@/lib/vi';

export const PROTEIN_LABELS: Record<string, string> = { ...vi.protein };

export const METHOD_LABELS: Record<string, string> = { ...vi.methods };

export const STATE_LABELS: Record<string, string> = { ...vi.orderStates };

export const KITCHEN_LABELS: Record<string, string> = { ...vi.kitchenStates };

export function formatPhone(e164: string) {
  const digits = e164.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return e164;
}

export function formatTime(iso: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'America/Chicago',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'America/Chicago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

/** Business date (YYYY-MM-DD) rendered as DD/MM/YYYY for Vietnamese readers. */
export function formatBusinessDate(date: string) {
  const [year, month, day] = date.split('-');
  if (!year || !month || !day) return date;
  return `${day}/${month}/${year}`;
}
