import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

/**
 * Installing Buildroom as an app (installable-app plan step 2). Chrome and Edge fire `beforeinstallprompt`
 * once the manifest is valid; we keep it and offer "Install Buildroom" in Settings and the palette, never a
 * banner. Safari on the Mac has no such event but installs through File › Add to Dock, so there the item opens
 * those steps. Nothing is offered once the app runs installed (display-mode standalone) or was just installed.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallState {
  prompt: InstallPromptEvent | null;    // the browser's install prompt, usable once
  installed: boolean;                   // running as the installed app, or installed in this session
  safariDock: boolean;                  // Safari on macOS: install via File › Add to Dock
  stepsOpen: boolean;                   // the Safari steps dialog
}

export const installStore = createStore<InstallState>()(() => ({ prompt: null, installed: false, safariDock: false, stepsOpen: false }));
export const useInstall = <T,>(pick: (s: InstallState) => T) => useStore(installStore, pick);
export const setInstallStepsOpen = (stepsOpen: boolean) => installStore.setState({ stepsOpen });

/** How this browser can install the app now: its own prompt, the Safari steps, or not at all. */
export function installWay(s: Pick<InstallState, 'prompt' | 'installed' | 'safariDock'> = installStore.getState()): 'prompt' | 'safari' | null {
  if (s.installed) return null;
  if (s.prompt) return 'prompt';
  return s.safariDock ? 'safari' : null;
}

/** Desktop Safari (not Chrome, Edge, Firefox or Opera, which all say "Safari" in their user agent too). */
export function isMacSafari(ua: string, touchPoints = 0): boolean {
  return /Macintosh/.test(ua) && touchPoints < 2 && /Version\/[\d.]+ .*Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS|OPR/.test(ua);
}

/** Start listening (App mount). Returns the stop function. */
export function startInstall(): () => void {
  const standalone = matchMedia('(display-mode: standalone)');
  const nav = navigator as Navigator & { standalone?: boolean };
  installStore.setState({
    installed: standalone.matches || nav.standalone === true,
    safariDock: isMacSafari(navigator.userAgent, navigator.maxTouchPoints),
  });
  const onPrompt = (e: Event) => { e.preventDefault(); installStore.setState({ prompt: e as InstallPromptEvent }); }; // no mini-infobar
  const onInstalled = () => installStore.setState({ installed: true, prompt: null });
  const onMode = () => installStore.setState({ installed: standalone.matches });
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  standalone.addEventListener('change', onMode);
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt);
    window.removeEventListener('appinstalled', onInstalled);
    standalone.removeEventListener('change', onMode);
  };
}

/** The Install action: the browser's own dialog where there is one, else the Safari steps. */
export async function install(): Promise<void> {
  const s = installStore.getState();
  if (s.prompt) {
    installStore.setState({ prompt: null }); // a prompt event works once
    await s.prompt.prompt();
    const { outcome } = await s.prompt.userChoice;
    if (outcome === 'accepted') installStore.setState({ installed: true });
  } else if (s.safariDock) setInstallStepsOpen(true);
}
