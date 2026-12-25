import type { Metadata, Viewport } from 'next';

import { AppShell } from '@/components/layout/app-shell';
import { getIntegrationStatus } from '@/lib/env';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Bánh Căn Ops',
    template: '%s | Bánh Căn Ops',
  },
  description: 'Internal order, kitchen and delivery operations for a family bánh căn business.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#234c38',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppShell integrationStatus={getIntegrationStatus()}>{children}</AppShell>
      </body>
    </html>
  );
}
