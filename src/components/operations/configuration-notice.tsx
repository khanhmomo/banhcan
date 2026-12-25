import { Card, CardContent } from '@/components/ui/card';

export function ConfigurationNotice() {
  return (
    <Card className="border-warning/50 bg-warning/25">
      <CardContent className="p-6">
        <h2 className="text-lg font-black">Database not configured</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          MongoDB is not configured yet, so live operations are unavailable. The owner must add
          MONGODB_URI and MONGODB_DB to the server environment and run the migration script. No
          demo or synthetic records are shown in operational views.
        </p>
      </CardContent>
    </Card>
  );
}
