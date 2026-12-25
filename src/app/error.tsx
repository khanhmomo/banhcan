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
          <CardTitle>Có lỗi xảy ra</CardTitle>
          <CardDescription>
            Thao tác chưa hoàn tất. Tải lại rồi thử lại; nếu đang thu tiền hoặc giao hàng, kiểm tra
            lại trạng thái trước khi thực hiện lại.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" onClick={reset} className="w-full sm:w-auto">
            Thử lại
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
