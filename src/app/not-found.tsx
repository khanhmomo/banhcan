import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function NotFound() {
  return (
    <div className="flex min-h-[50dvh] items-center justify-center">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Không tìm thấy trang</CardTitle>
          <CardDescription>Trang này không tồn tại.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/orders">Về trang đơn hàng</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
