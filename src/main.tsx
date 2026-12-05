import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './app/app.css';
import { App } from './app/App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Debug handle for smoke tests and the console (?debug or dev server only).
if (import.meta.env.DEV || /[?&]debug\b/.test(location.search)) {
  void Promise.all([import('./core/model/store'), import('./app/ViewportHost')]).then(([store, host]) => {
    (window as unknown as Record<string, unknown>).__buildroom = { ...store, viewport: () => host.activeViewport };
  });
}
