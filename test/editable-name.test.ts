/**
 * Guard: one way to edit a name in place (docs/design-system.md "Names"). Every rename in the app goes through
 * EditableName, so double-click, F2, Enter, Esc and blur behave the same in the parts list, the part card and the top bar.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nameEdit } from '../src/ui/components/editable-name';

const APP = join(__dirname, '../src/app');
const files = readdirSync(APP).filter((f) => /\.tsx?$/.test(f)).map((f) => ({ f, src: readFileSync(join(APP, f), 'utf8') }));

describe('EditableName', () => {
  it('commits only a real, trimmed change', () => {
    expect(nameEdit('  Bauble large ', 'Bauble')).toBe('Bauble large');
    expect(nameEdit('Bauble ', 'Bauble')).toBeUndefined();
    expect(nameEdit('   ', 'Bauble')).toBeUndefined();
  });

  it('is the only place a name is edited', () => {
    for (const { f, src } of files) {
      if (/run\(\s*'(parts|build)\.rename'/.test(src)) expect(src, `${f} renames without EditableName`).toMatch(/<EditableName\b/);
      expect(src, `${f} has its own name field`).not.toMatch(/aria-label="[^"]*\bname"/i);
    }
    expect(files.map((x) => x.f)).not.toContain('RenameField.tsx');
  });

  it('every part name shown as a heading or row can be double-clicked', () => {
    const card = files.find((x) => x.f === 'PartInspector.tsx')!.src;
    const list = files.find((x) => x.f === 'PartsColumn.tsx')!.src;
    const top = files.find((x) => x.f === 'TopBar.tsx')!.src;
    for (const src of [card, list, top]) expect(src).toMatch(/<EditableName\b/);
    // no hand-rolled double-click rename next to it
    for (const { f, src } of files) if (f !== 'Pane.tsx') expect(src, f).not.toMatch(/onDoubleClick/);
  });
});
