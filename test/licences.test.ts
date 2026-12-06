import { describe, expect, it } from 'vitest';
import { isPermissive, judge, licenceOf } from '../scripts/licences/policy';

describe('licence policy', () => {
  it('accepts permissive licences and expressions', () => {
    expect(isPermissive('MIT')).toBe(true);
    expect(isPermissive('(MIT OR GPL-3.0-only)')).toBe(true);
    expect(isPermissive('MIT AND Apache-2.0')).toBe(true);
    expect(isPermissive('MIT AND LGPL-3.0-or-later')).toBe(false);
  });
  it('refuses copyleft, non-commercial and missing licences', () => {
    expect(judge('x', 'GPL-3.0-only', false).ok).toBe(false);
    expect(judge('x', 'AGPL-3.0-or-later', true).ok).toBe(false);
    expect(judge('x', 'CC-BY-NC-4.0', false).ok).toBe(false);
    expect(judge('x', '', false).ok).toBe(false);
    expect(judge('x', 'UNLICENSED', false).ok).toBe(false);
    expect(judge('x', 'LGPL-2.1', true).ok).toBe(false); // LGPL only by named exception
  });
  it('holds exceptions to the recorded licence and to where they ship', () => {
    expect(judge('occt-import-js', 'LGPL-2.1', true).ok).toBe(true);
    expect(judge('occt-import-js', 'GPL-2.0', true).ok).toBe(false);
    expect(judge('@img/sharp-libvips-linux-x64', 'LGPL-3.0-or-later', false).ok).toBe(true);
    expect(judge('@img/sharp-libvips-linux-x64', 'LGPL-3.0-or-later', true).ok).toBe(false);
  });
  it('reads every package.json licence shape', () => {
    expect(licenceOf({ license: 'MIT' })).toBe('MIT');
    expect(licenceOf({ license: { type: 'ISC' } })).toBe('ISC');
    expect(licenceOf({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('MIT OR Apache-2.0');
    expect(licenceOf({})).toBe('');
  });
});
