/**
 * Which licences Buildroom may ship (CLAUDE.md §1.7): permissive ones, plus LGPL for a library that is loaded
 * as its own replaceable file. Used by the build (scripts/licences/vite-plugin.ts: the notice page, and a
 * failed build for a shipped package that breaks the rule) and by `npm run licences` (every production package).
 */

/** SPDX ids that are fine anywhere. */
export const PERMISSIVE = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Zlib', 'BlueOak-1.0.0',
  'CC0-1.0', 'Unlicense', 'Python-2.0', 'CC-BY-4.0',
  'OFL-1.1', // fonts (Inter): free to bundle and ship with software; only selling the font on its own is restricted
]);

/**
 * Weak copyleft by exception, one package at a time, with the reason it complies. `shipped: true` means it
 * reaches the browser and its notice page entry says how it is kept separate and replaceable.
 */
export const EXCEPTIONS: Record<string, { licence: string; shipped: boolean; why: string }> = {
  'occt-import-js': {
    licence: 'LGPL-2.1', shipped: true,
    why: 'Open CASCADE compiled to WebAssembly. Loaded as separate files on the first CAD file (STEP, IGES, BREP) and used only through its published interface, so it can be replaced.',
  },
  // manifold-3d's Node command-line tools (glTF export) depend on sharp; nothing of it reaches the browser.
  '@img/sharp-wasm32': { licence: 'Apache-2.0 AND LGPL-3.0-or-later AND MIT', shipped: false, why: 'Node-only (sharp), not bundled.' },
  '@img/sharp-libvips-linux-x64': { licence: 'LGPL-3.0-or-later', shipped: false, why: 'Node-only (sharp), not bundled.' },
  '@img/sharp-libvips-linuxmusl-x64': { licence: 'LGPL-3.0-or-later', shipped: false, why: 'Node-only (sharp), not bundled.' },
  '@img/sharp-libvips-darwin-arm64': { licence: 'LGPL-3.0-or-later', shipped: false, why: 'Node-only (sharp), not bundled.' },
  '@img/sharp-libvips-darwin-x64': { licence: 'LGPL-3.0-or-later', shipped: false, why: 'Node-only (sharp), not bundled.' },
  '@img/sharp-libvips-linux-arm64': { licence: 'LGPL-3.0-or-later', shipped: false, why: 'Node-only (sharp), not bundled.' },
};

/** The licence field of a package.json as one SPDX expression ('' when there is none). */
export function licenceOf(pkg: { license?: unknown; licenses?: unknown }): string {
  const l = pkg.license ?? pkg.licenses;
  if (typeof l === 'string') return l.trim();
  if (Array.isArray(l)) return l.map((x) => (typeof x === 'string' ? x : (x as { type?: string }).type ?? '')).filter(Boolean).join(' OR ');
  if (l && typeof l === 'object' && typeof (l as { type?: unknown }).type === 'string') return (l as { type: string }).type;
  return '';
}

/** True when an SPDX expression only needs permissive terms (any OR branch that is all permissive). */
export function isPermissive(expr: string): boolean {
  const e = expr.replace(/[()]/g, ' ').trim();
  if (!e) return false;
  return e.split(/\s+OR\s+/i).some((alt) => alt.split(/\s+AND\s+/i).every((id) => PERMISSIVE.has(id.trim())));
}

export interface Verdict { ok: boolean; reason?: string }

/**
 * Judge one package. `shipped` = it reaches the browser. Exceptions only hold for the exact licence recorded,
 * so a licence change upstream fails the check until someone looks again.
 */
export function judge(name: string, expr: string, shipped: boolean): Verdict {
  const ex = EXCEPTIONS[name];
  if (ex) {
    if (ex.licence !== expr) return { ok: false, reason: `licence changed from ${ex.licence} to ${expr || 'none'}: check it again` };
    if (shipped && !ex.shipped) return { ok: false, reason: `${expr} is allowed only while it is not bundled, but it now ships to the browser` };
    return { ok: true };
  }
  if (!expr) return { ok: false, reason: 'no licence' };
  if (/^(SEE LICEN[SC]E|UNLICENSED)/i.test(expr)) return { ok: false, reason: `licence "${expr}" needs a person to read it` };
  if (isPermissive(expr)) return { ok: true };
  if (/\bA?GPL|SSPL|\bNC\b|NonCommercial|BUSL|Commons-Clause|Elastic/i.test(expr)) return { ok: false, reason: `${expr} is not allowed (copyleft or non-commercial)` };
  return { ok: false, reason: `${expr} is not on the allowed list (scripts/licences/policy.ts)` };
}
