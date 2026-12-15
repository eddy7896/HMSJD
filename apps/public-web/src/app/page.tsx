import { getPublicPageTitle } from '../config.ts';
import { Icon } from './Icon.tsx';
import { PublicHero } from './PublicHero.tsx';

export default function HomePage() {
  return (
    <main className="public-shell">
      <PublicHero title={getPublicPageTitle()} subtitle="Monthly totals published by the mosque" />
      <p className="note">
        <Icon name="shield" />
        Scan the QR code your mosque shares to open its monthly summary. Only totals are published.
      </p>
      <div className="skyline" aria-hidden="true" />
    </main>
  );
}
