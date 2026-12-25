import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { PasscodeForm } from '@/app/sign-in/passcode-form';
import { getServerEnv } from '@/lib/env';
import { getSession } from '@/server/session';

export const metadata: Metadata = { title: 'Mở khóa' };

export const dynamic = 'force-dynamic';

export default async function SignInPage() {
  const session = await getSession();
  if (session) redirect('/orders');
  const env = getServerEnv();
  const configured = Boolean(env.ACCESS_PASSCODE && env.SESSION_SECRET);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/logo-96.png" alt="" className="size-9 rounded-full" />
          <span className="text-lg font-semibold tracking-tight text-foreground">
            Bánh căn Cô My
          </span>
        </div>
        {configured ? (
          <>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Mở khóa thiết bị này
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Nhập mật mã dùng chung. Thiết bị sẽ được mở khóa trong 30 ngày.
            </p>
            <PasscodeForm />
          </>
        ) : (
          <div className="rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-foreground">
            Chưa cấu hình truy cập. Chủ nhà cần đặt <code className="text-xs">ACCESS_PASSCODE</code>{' '}
            and <code className="text-xs">SESSION_SECRET</code> trong môi trường máy chủ.
          </div>
        )}
      </div>
    </main>
  );
}
