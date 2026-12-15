import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../documentation/design-system/tokens.css';
import './styles.css';
import { App } from './App.tsx';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The service worker keeps the app on the phone so it opens offline. Only in the built app: in development it
// would serve stale files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
