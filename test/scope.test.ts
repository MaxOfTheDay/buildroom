import { describe, expect, it } from 'vitest';
import { scopeLine, scopeObject, selectionScope, shapeReach, isPartial } from '../src/core/model/scope';
import { whatCopies, newCopies } from '../src/core/model/diff';
import type { Build } from '../src/core/model/types';

const m = new Float32Array(16);
const build = {
  parts: { a: { id: 'a', name: 'Cracked_bauble' }, b: { id: 'b', name: 'Hook' }, c: { id: 'c', name: 'Tree' } },
  instances: {
    a1: { id: 'a1', partId: 'a', transform: m }, a2: { id: 'a2', partId: 'a', transform: m },
    b1: { id: 'b1', partId: 'b', transform: m }, b2: { id: 'b2', partId: 'b', transform: m }, b3: { id: 'b3', partId: 'b', transform: m },
    c1: { id: 'c1', partId: 'c', transform: m },
  },
} as unknown as Build;

describe('selection scope: a part is the shape, a copy is where one sits', () => {
  it('names one copy of several by its place', () => {
    const s = selectionScope(build, ['a2']);
    expect(s).toMatchObject({ kind: 'part', selected: 1, total: 2, index: 2 });
    expect(isPartial(s)).toBe(true);
    expect(scopeLine(s)).toBe('Copy 2 of 2');
    expect(scopeObject(s)).toBe('copy 2 of Cracked bauble');
  });
  it('says all copies, some copies, or nothing for a single-copy part', () => {
    expect(scopeLine(selectionScope(build, ['b1', 'b2', 'b3']))).toBe('All 3 copies');
    expect(scopeObject(selectionScope(build, ['b1', 'b2', 'b3']))).toBe('Hook (3 copies)');
    expect(scopeLine(selectionScope(build, ['b1', 'b3']))).toBe('2 of 3 copies');
    expect(scopeObject(selectionScope(build, ['b1', 'b3']))).toBe('2 copies of Hook');
    expect(scopeLine(selectionScope(build, ['c1']))).toBe('');
    expect(scopeObject(selectionScope(build, ['c1']))).toBe('Tree');
    expect(isPartial(selectionScope(build, ['b1', 'b2', 'b3']))).toBe(false);
  });
  it('counts copies over several parts', () => {
    expect(scopeLine(selectionScope(build, ['a1', 'b1', 'c1']))).toBe('3 copies of 3 parts');
    expect(whatCopies(build, ['a1', 'b1'])).toBe('2 copies');
  });
  it('history names what went, and new copies by part', () => {
    expect(whatCopies(build, ['a1'])).toBe('copy 1 of Cracked bauble');
    expect(newCopies(build, ['b2'])).toBe('Hook');
    expect(newCopies(build, ['b2', 'b3'])).toBe('2 copies of Hook');
  });
  it('shape tools reach every copy of the part', () => {
    expect(shapeReach(build, ['a'])).toBe('both copies');
    expect(shapeReach(build, ['b'])).toBe('all 3 copies');
    expect(shapeReach(build, ['c'])).toBe('');
  });
});

import { freeName } from '../src/core/commands/ops/import';
describe('names on add', () => {
  it('numbers a taken name, after the highest free one', () => {
    expect(freeName('Bauble', new Set(['Tree']))).toBe('Bauble');
    expect(freeName('Bauble', new Set(['Bauble']))).toBe('Bauble 2');
    expect(freeName('Bauble', new Set(['Bauble', 'Bauble 2']))).toBe('Bauble 3');
    expect(freeName('Bauble 2', new Set(['Bauble', 'Bauble 2']))).toBe('Bauble 3');
  });
});
