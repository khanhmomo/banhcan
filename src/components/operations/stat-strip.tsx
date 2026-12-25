import { cn } from '@/lib/utils';

export type Stat = {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'success' | 'warning' | 'destructive';
};

const toneClass: Record<NonNullable<Stat['tone']>, string> = {
  default: 'text-foreground',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
};

export function StatStrip({ stats, className }: { stats: Stat[]; className?: string }) {
  return (
    <dl
      className={cn(
        'mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-border bg-card px-3.5 py-2.5 text-sm',
        className,
      )}
    >
      {stats.map((stat, index) => (
        <div key={stat.label} className="flex items-baseline gap-1.5">
          <dt className="text-xs text-muted-foreground">{stat.label}</dt>
          <dd className={cn('font-semibold tabular-nums', toneClass[stat.tone ?? 'default'])}>
            {stat.value}
          </dd>
          {index < stats.length - 1 ? (
            <span aria-hidden className="ml-3.5 hidden h-3.5 w-px bg-border sm:inline-block" />
          ) : null}
        </div>
      ))}
    </dl>
  );
}
