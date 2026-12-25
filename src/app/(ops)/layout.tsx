import { AppShell } from '@/components/layout/app-shell';
import { getIntegrationStatus } from '@/lib/env';
import { requireActor } from '@/server/auth/session';

export const dynamic = 'force-dynamic';

export default async function OperationsLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor(['owner', 'operator', 'driver']);
  return (
    <AppShell
      user={{ displayName: actor.displayName, email: actor.email, roles: actor.roles }}
      integrationStatus={getIntegrationStatus()}
    >
      {children}
    </AppShell>
  );
}
