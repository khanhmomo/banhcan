'use client';

import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Application error', error.message, error.digest);
  }, [error]);

  return (
    <div className="flex min-h-[50dvh] items-center justify-center">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Something went wrong</CardTitle>
          <CardDescription>
            The operation was not completed. Refresh and try again; if this were a live workflow,
            verify the server state before repeating a payment or delivery action.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={reset} className="w-full sm:w-auto">
            Try again
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
