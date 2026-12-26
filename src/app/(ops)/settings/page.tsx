import type { Metadata } from 'next';
import Link from 'next/link';

import { PageHeader } from '@/components/operations/page-header';
import { OriginPanel } from '@/components/operations/origin-panel';
import { InstallPanel } from '@/components/pwa/install-panel';
import { vi } from '@/lib/vi';
import { requireSession } from '@/server/session';
import { getDeliveryOrigin } from '@/server/services/settings';
import { getServerEnv } from '@/lib/env';
import { displayLocationText } from '@/lib/location-display';

export const metadata: Metadata = { title: vi.pwa.settingsTitle };
export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requireSession();
  const origin = getServerEnv().MONGODB_URI ? await getDeliveryOrigin() : null;
  return (
    <div>
      <PageHeader title={vi.pwa.settingsTitle} />
      <div className="grid grid-cols-[minmax(0,1fr)] max-w-xl gap-4">
        <OriginPanel current={origin ? displayLocationText(origin) : null} />
        <InstallPanel />
        <Link
          href="/settings/data"
          className="block rounded-lg border border-border bg-card outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.dataManagement.title}
          </h2>
          <p className="px-4 py-3 text-xs text-muted-foreground">{vi.dataManagement.subtitle}</p>
        </Link>
        <section className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-4 py-2.5 text-sm font-semibold">
            {vi.pwa.aboutTitle}
          </h2>
          <div className="flex items-center gap-3 px-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/logo-96.png" alt="" className="size-12 rounded-full" />
            <div>
              <p className="text-sm font-medium text-foreground">{vi.common.appName}</p>
              <p className="text-xs text-muted-foreground">{vi.pwa.aboutBody}</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
