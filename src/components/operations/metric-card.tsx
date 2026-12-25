import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function MetricCard({
  label,
  value,
  detail,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  detail?: string;
  tone?: 'default' | 'success' | 'warning' | 'destructive';
}) {
  return (
    <Card
      className={cn(
        'min-w-0',
        tone === 'success' && 'border-success/70 bg-success/50',
        tone === 'warning' && 'border-warning/70 bg-warning/40',
        tone === 'destructive' && 'border-destructive/25 bg-destructive/8',
      )}
    >
      <CardContent className="p-4 sm:p-5">
        <p className="text-[10px] font-black tracking-[0.12em] break-words text-muted-foreground uppercase sm:text-xs">
          {label}
        </p>
        <p className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">{value}</p>
        {detail ? (
          <p className="mt-1 text-xs leading-5 font-semibold text-muted-foreground">{detail}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
