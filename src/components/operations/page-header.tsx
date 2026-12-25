import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export function PageHeader({
  eyebrow,
  title,
  description,
  badge,
  className,
}: {
  eyebrow: string;
  title: string;
  description: string;
  badge?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="max-w-3xl">
        <p className="text-xs font-black tracking-[0.2em] text-primary uppercase">{eyebrow}</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-foreground sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-base leading-7 text-muted-foreground">{description}</p>
      </div>
      {badge ? (
        <Badge variant="warning" className="shrink-0 px-3 py-1.5">
          {badge}
        </Badge>
      ) : null}
    </div>
  );
}
