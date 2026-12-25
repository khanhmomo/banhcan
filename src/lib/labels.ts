export const PROTEIN_LABELS: Record<string, string> = {
  regular: 'Regular',
  beef_only: 'Beef only',
  no_shrimp: 'No shrimp',
  custom: 'Custom',
};

export const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  zelle: 'Zelle',
  venmo: 'Venmo',
  other: 'Other',
};

export const STATE_LABELS: Record<string, string> = {
  open: 'Open',
  assigned: 'Assigned',
  delivered: 'Delivered',
  picked_up: 'Picked up',
  canceled: 'Canceled',
};

export function formatPhone(e164: string) {
  const digits = e164.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return e164;
}

export function formatTime(iso: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}
