import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { licenceCollector, licences } from './scripts/licences/vite-plugin';
import { recentChanges } from './scripts/whats-new';

/**
 * Shown in About Buildroom and the update notice. CI sets GITHUB_SHA; local builds ask git. The version is the
 * build date (each deploy is a version, so the date tells people how current it is); the commit tells two
 * deploys of one day apart.
 */
function buildInfo() {
  let commit = process.env.GITHUB_SHA ?? '';
  if (!commit) try { commit = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a checkout */ }
  const built = new Date().toISOString();
  const date = built.slice(0, 10);
  return { version: date.replaceAll('-', '.'), commit: commit.slice(0, 7), date, built };
}
const BUILD = buildInfo();

/** `version.json` beside index.html: open windows compare it with their own stamp to notice a new deploy (src/app/updates.ts). */
const versionFile = (): Plugin => ({
  name: 'buildroom-version-json',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit: BUILD.commit, built: BUILD.built }) }); },
});

/**
 * Offline (installable-app plan step 3): a Workbox service worker in prompt mode. It keeps the app, its workers,
 * the Cut/Scale engine and the Latin fonts from install on; the STEP reader, samples and other font subsets on
 * first use; never the benchmark scenes or version.json. A new version waits until the user reloads from the
 * notice (src/app/updates.ts, src/app/sw.ts). Kill switch: build with PWA_SELF_DESTROY=1 and deploy, and every
 * installed copy removes its worker and caches on its next visit.
 */
const offline = () => VitePWA({
  registerType: 'prompt',
  injectRegister: false,            // registered by src/app/sw.ts (skipped with ?nosw)
  manifest: false,                  // public/manifest.webmanifest
  selfDestroying: process.env.PWA_SELF_DESTROY === '1',
  workbox: {
    globPatterns: ['index.html', 'third-party-licences.html', 'manifest.webmanifest', 'icons/*', 'assets/*.{js,css,wasm}', 'assets/inter-latin-wght-normal-*.woff2', 'assets/inter-latin-ext-wght-normal-*.woff2'],
    globIgnores: ['assets/occt-import-js-*.wasm'],
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
    navigateFallback: 'index.html',
    navigateFallbackDenylist: [/\/bench\//, /third-party-licences/],
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      { urlPattern: /\/assets\/occt-import-js-[^/]+\.wasm$/, handler: 'CacheFirst', options: { cacheName: 'cad-reader', expiration: { maxEntries: 2 } } },
      { urlPattern: /\/assets\/inter-[^/]+\.woff2$/, handler: 'CacheFirst', options: { cacheName: 'fonts', expiration: { maxEntries: 20 } } },
      { urlPattern: /\/samples\//, handler: 'StaleWhileRevalidate', options: { cacheName: 'samples', expiration: { maxEntries: 60 } } },
    ],
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), licences(), versionFile(), offline()],
  base: './',
  define: { __BUILD_INFO__: JSON.stringify(BUILD), __WHATS_NEW__: JSON.stringify(recentChanges()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  worker: { format: 'es', plugins: () => [licenceCollector()] },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
