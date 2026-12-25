import { TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/utils';

export function MilestoneNotice({
  title = 'Display fixture only',
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="note"
      className={cn(
        'mb-5 flex gap-3 rounded-2xl border border-warning/40 bg-warning/45 p-4 text-sm leading-6 text-foreground',
        className,
      )}
    >
      <TriangleAlert className="mt-1 size-5 shrink-0 text-warning-foreground" aria-hidden />
      <div>
        <strong className="font-black">{title}: </strong>
        {children}
      </div>
    </div>
  );
}
