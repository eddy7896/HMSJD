import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/noto-nastaliq-urdu/400.css';
import '@fontsource/noto-nastaliq-urdu/700.css';
import '../../../../documentation/design-system/tokens.css';
import './globals.css';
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
