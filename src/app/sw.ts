/// <reference types="vite-plugin-pwa/client" />
/**
 * The service worker that keeps Buildroom working offline (vite.config.ts `offline()`, installable-app plan
 * step 3). Prompt mode: a new version installs in the background and then waits; it takes over only when the
 * user reloads from the new-version notice (src/app/updates.ts), never by itself.
 *
 * `?nosw` removes the worker for this site and skips registering it (escape hatch for support and debugging).
 */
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
    registerSW({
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

/** Resolve with the promise, or after `ms` whatever it does (a step that hangs must never hold the reload). */
const within = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p, new Promise<undefined>((done) => setTimeout(() => done(undefined), ms))]);

/** How long each step of the switch may take before the page reloads anyway. */
export const SWITCH_LIMITS = { check: 5_000, install: 30_000, activate: 5_000 };

/** The worker that is still downloading the new version, if any, resolved once it has installed (or failed). */
function installed(r: ServiceWorkerRegistration): Promise<void> {
  const w = r.installing;
  if (!w) return Promise.resolve();
  return new Promise((done) => {
    w.addEventListener('statechange', () => { if (w.state !== 'installing') done(); });
  });
}

/** The waiting worker has taken over (activated), or this page got a new controller. */
function activated(w: ServiceWorker): Promise<void> {
  return new Promise((done) => {
    if (w.state === 'activated' || w.state === 'redundant') { done(); return; }
    w.addEventListener('statechange', () => { if (w.state === 'activated' || w.state === 'redundant') done(); });
    navigator.serviceWorker?.addEventListener('controllerchange', () => done(), { once: true });
  });
}

export type SwitchStep = 'download' | 'switch';

/**
 * Reload onto the new version. With a worker, a plain reload would serve the old version from its cache, so:
 * ask the server for the newest worker (a later deploy may have replaced the one already waiting), let it finish
 * downloading, tell it to take over, and reload once it has activated. The page reloads itself rather than waiting
 * for the worker to take control of it: a page the worker never controlled (first visit, a private window, a hard
 * reload) gets no `controllerchange`, and that wait hung forever. Every step has a limit, after which the page
 * reloads anyway. Without a worker (?nosw, unsupported, dev) the page just reloads.
 */
export async function reloadOntoNewVersion(onStep: (s: SwitchStep) => void = () => {}): Promise<void> {
  await switchWorker(registration, onStep);
  location.reload();
}

/** The worker steps of `reloadOntoNewVersion`, without the reload (tested with fake registrations). */
export async function switchWorker(r: ServiceWorkerRegistration | undefined, onStep: (s: SwitchStep) => void = () => {}): Promise<void> {
  if (r) {
    onStep('download');
    await within(r.update().catch(() => {}), SWITCH_LIMITS.check);
    await within(installed(r), SWITCH_LIMITS.install);
    const w = r.waiting;
    if (w) {
      onStep('switch');
      w.postMessage({ type: 'SKIP_WAITING' });
      await within(activated(w), SWITCH_LIMITS.activate);
    }
  }
}
