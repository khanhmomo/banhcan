const timeZone = 'America/Chicago';

function partsInTimeZone(date: Date): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]),
  );
}

function asUtc(parts: Record<string, number>): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second ?? 0,
  );
}

/** Convert a local America/Chicago date/time to a UTC instant, including DST offsets. */
export function chicagoLocalToUtc(businessDate: string, localTime: string): Date {
  const [hours, minutes] = localTime.split(':').map(Number);
  const [year, month, day] = businessDate.split('-').map(Number);
  let utcGuess = Date.UTC(year, month - 1, day, hours, minutes, 0);

  for (let index = 0; index < 2; index += 1) {
    const zoned = partsInTimeZone(new Date(utcGuess));
    const offset = asUtc(zoned) - utcGuess;
    utcGuess = Date.UTC(year, month - 1, day, hours, minutes, 0) - offset;
  }

  return new Date(utcGuess);
}

/** Format a UTC instant as HH:mm in America/Chicago wall-clock time. */
export function chicagoTimeHHmm(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}
