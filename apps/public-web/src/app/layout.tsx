import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getPublicPageTitle } from '../config.ts';

export const metadata: Metadata = {
  title: getPublicPageTitle(),
  description: 'Published monthly mosque fund totals.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body>{children}</body>
    </html>
  );
}
