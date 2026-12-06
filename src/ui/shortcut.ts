/** Apple keyboard conventions (⌘ for Mod, Ctrl+click is a right-click). */
export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mac = IS_MAC;
/** 'Mod+D' → '⌘D' on a Mac, 'Ctrl+D' elsewhere. */
export const formatShortcut = (s: string, isMac = mac) => (isMac ? s.replace(/Mod\+/g, '⌘').replace(/Shift\+/g, '⇧') : s.replace(/Mod\+/g, 'Ctrl+'));
