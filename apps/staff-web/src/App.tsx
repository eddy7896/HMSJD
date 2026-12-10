import { getAppTitle } from './config.ts';

export function App() {
  return (
    <main>
      <h1>{getAppTitle()}</h1>
      <p>Proof of concept staff web app skeleton.</p>
    </main>
  );
}
