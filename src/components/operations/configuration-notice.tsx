import { TriangleAlert } from 'lucide-react';

export function ConfigurationNotice() {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div>
        <p className="font-medium">Database not configured</p>
        <p className="mt-0.5 text-muted-foreground">
          The owner must add <code className="text-xs">MONGODB_URI</code> and{' '}
          <code className="text-xs">MONGODB_DB</code> to the server environment and run the
          migration script before operations are available.
        </p>
      </div>
    </div>
  );
}
