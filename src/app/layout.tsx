import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';

import { PwaManager } from '@/components/pwa/pwa-manager';

import './globals.css';

const inter = Inter({
  subsets: ['latin', 'vietnamese'],
  display: 'swap',
  variable: '--font-inter',
});

const productionUrl = new URL('https://banhcan.ktprod.com');

export const metadata: Metadata = {
  metadataBase: productionUrl,
  alternates: { canonical: '/' },
  applicationName: 'Bánh căn Cô My',
  title: {
    default: 'Bánh căn Cô My',
    template: '%s | Bánh căn Cô My',
  },
  description: 'Quản lý đơn hàng, bếp và giao hàng cho tiệm bánh căn gia đình.',
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/icons/icon-180.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'Bánh căn Cô My',
    statusBarStyle: 'default',
  },
  other: {
    'apple-mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-status-bar-style': 'default',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#f5f5f4',
  interactiveWidget: 'resizes-content',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={inter.variable}>
      <body style={{ fontFamily: 'var(--font-inter), ui-sans-serif, system-ui, sans-serif' }}>
        {children}
        <PwaManager />
      </body>
    </html>
  );
}
