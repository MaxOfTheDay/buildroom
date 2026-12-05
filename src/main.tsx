import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './app/app.css';
import { App } from './app/App';
import * as store from './core/model/store';
import * as host from './app/ViewportHost';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Debug handle for smoke tests and the console (?debug or dev server only).
if (import.meta.env.DEV || /[?&]debug\b/.test(location.search)) {
  (window as unknown as Record<string, unknown>).__buildroom = { ...store, viewport: () => host.activeViewport, interaction: () => host.activeInteraction };
}
