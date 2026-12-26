'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { businessDate } from '@/domain/operations';
import { vi } from '@/lib/vi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

function formatDdMmYyyy(date: string) {
  const [year, month, day] = date.split('-');
  if (!year || !month || !day) return date;
  return `${day}/${month}/${year}`;
}

function shiftDate(date: string, days: number) {
  const base = new Date(`${date}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function DateNavInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const today = businessDate(new Date().toISOString());
  const value = searchParams.get('date') ?? today;

  function navigate(nextDate: string) {
    if (!nextDate) return;
    const params = new URLSearchParams(searchParams.toString());
    if (nextDate === today) {
      params.delete('date');
    } else {
      params.set('date', nextDate);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  return (
    <div className="flex items-center gap-1 whitespace-nowrap">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 w-8 px-0"
        aria-label={vi.common.previousDay}
        onClick={() => navigate(shiftDate(value, -1))}
      >
        <ChevronLeft aria-hidden />
      </Button>
      <div className="relative h-9 w-[5.75rem] shrink-0 sm:w-[6.5rem]">
        <Input
          type="date"
          aria-label={vi.common.businessDate}
          value={value}
          onChange={(event) => navigate(event.target.value)}
          className="absolute inset-0 h-9 w-full cursor-pointer opacity-0"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md border border-input bg-background text-xs font-medium whitespace-nowrap tabular-nums sm:text-sm"
        >
          {formatDdMmYyyy(value)}
        </span>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 w-8 px-0"
        aria-label={vi.common.nextDay}
        onClick={() => navigate(shiftDate(value, 1))}
      >
        <ChevronRight aria-hidden />
      </Button>
      {value !== today ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 px-2 text-xs"
          onClick={() => navigate(today)}
        >
          {vi.common.today}
        </Button>
      ) : null}
    </div>
  );
}

export function DateNav() {
  return (
    <Suspense fallback={<div className="h-9 w-40 rounded-md bg-muted" />}>
      <DateNavInner />
    </Suspense>
  );
}
