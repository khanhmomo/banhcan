import { AppShell } from '@/components/layout/app-shell';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { getIntegrationStatus } from '@/lib/env';
import { requireSession } from '@/server/session';

export const dynamic = 'force-dynamic';

export default async function OperationsLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  return (
    <RealtimeProvider>
      <AppShell deviceLabel={session.device} integrationStatus={getIntegrationStatus()}>
        {children}
      </AppShell>
    </RealtimeProvider>
  );
}
