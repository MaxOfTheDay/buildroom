const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** 'Mod+D' → '⌘D' on a Mac, 'Ctrl+D' elsewhere. */
export const formatShortcut = (s: string, isMac = mac) => (isMac ? s.replace(/Mod\+/g, '⌘').replace(/Shift\+/g, '⇧') : s.replace(/Mod\+/g, 'Ctrl+'));
