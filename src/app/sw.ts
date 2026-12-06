/// <reference types="vite-plugin-pwa/client" />
/**
 * The service worker that keeps Buildroom working offline (vite.config.ts `offline()`, installable-app plan
 * step 3). Prompt mode: a new version installs in the background and then waits; it takes over only when the
 * user reloads from the new-version notice (src/app/updates.ts), never by itself.
 *
 * `?nosw` removes the worker for this site and skips registering it (escape hatch for support and debugging).
 */
let update: ((reloadPage?: boolean) => Promise<void>) | undefined;
let registration: ServiceWorkerRegistration | undefined;

export const noServiceWorker = (search = location.search) => /[?&]nosw\b/.test(search);

/** Register (App mount). `onWaiting` runs when a new version has installed and waits for a reload. */
export function startServiceWorker(onWaiting: () => void): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  if (noServiceWorker()) {
    void navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()));
    return;
  }
  void import('virtual:pwa-register').then(({ registerSW }) => {
    update = registerSW({
      immediate: true,
      onNeedRefresh: onWaiting,
      onRegisteredSW: (_url, r) => { registration = r; },
    });
  });
}

/** Ask the server for a newer worker now (after version.json said a new deploy is live): it downloads in the background. */
export function fetchNewWorker(): void {
  void registration?.update().catch(() => { /* offline: the next check tries again */ });
}

const INSTALL_WAIT_MS = 60_000;

/** The worker that is still downloading the new version, if any, resolved once it has installed (or failed). */
function installed(r: ServiceWorkerRegistration): Promise<void> {
  const w = r.installing;
  if (!w) return Promise.resolve();
  return new Promise((done) => {
    const t = setTimeout(done, INSTALL_WAIT_MS);
    w.addEventListener('statechange', () => { if (w.state !== 'installing') { clearTimeout(t); done(); } });
  });
}

/**
 * Reload onto the new version. With a worker, a plain reload would serve the old version from its cache, so a
 * new worker is fetched if needed, allowed to take over, and the page reloads when it does. Without one
 * (?nosw, unsupported, dev) the page just reloads.
 */
export async function reloadOntoNewVersion(): Promise<void> {
  const r = registration;
  if (r && update) {
    if (!r.waiting) {
      await r.update().catch(() => {});
      await installed(r);
    }
    if (r.waiting) { await update(true); return; } // skip waiting; the page reloads once the new worker controls it
  }
  location.reload();
}
