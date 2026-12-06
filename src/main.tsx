import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css'; // self-hosted Inter (OFL-1.1): no third-party request, works offline
import './ui/theme.css';
import './ui/tokens.css';
import './app/app.css';
import { App } from './app/App';
import * as store from './core/model/store';
import * as host from './app/ViewportHost';
import { issuesStore } from './core/issues/store';
import { visibility } from './core/model/visibility';
import { hover } from './core/model/hover';
import { meshes, geometryWorker } from './geometry/client';
import { checkForUpdate } from './app/updates';
import { fileStore, projectBlob } from './app/project';

// ?ui opens the design-system gallery instead of the app.
const uiGallery = /[?&]ui\b/.test(location.search);
const Root = uiGallery ? lazy(() => import('./ui/Gallery').then((m) => ({ default: m.Gallery }))) : App;
createRoot(document.getElementById('root')!).render(<StrictMode><Suspense><Root /></Suspense></StrictMode>);

// Debug handle for smoke tests and the console (?debug or dev server only).
if (import.meta.env.DEV || /[?&]debug\b/.test(location.search)) {
  (window as unknown as Record<string, unknown>).__buildroom = { ...store, issues: issuesStore, visibility, hover, meshCount: () => meshes.ids().length, workerMeshCount: () => geometryWorker().meshCount(), viewport: () => host.activeViewport, interaction: () => host.activeInteraction, checkUpdate: () => checkForUpdate(),
    project: { blob: () => projectBlob(store.scene.getState().build), file: () => fileStore.getState() } };
}
