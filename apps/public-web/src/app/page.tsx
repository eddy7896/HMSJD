import { getPublicPageTitle } from '../config.ts';

export default function HomePage() {
  return (
    <main>
      <h1>{getPublicPageTitle()}</h1>
      <p>Public monthly totals page skeleton.</p>
    </main>
  );
}
