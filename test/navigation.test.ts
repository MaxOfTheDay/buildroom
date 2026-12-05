import { describe, expect, it } from 'vitest';
import { MOUSE } from 'three';
import { navActions, orbitButtons, leftOrbits } from '../src/viewport/navigation';

const none = { shiftKey: false, ctrlKey: false, metaKey: false };
const shift = { ...none, shiftKey: true }, ctrl = { ...none, ctrlKey: true }, cmd = { ...none, metaKey: true };

describe('mouse navigation presets', () => {
  it('maps buttons and modifiers per preset', () => {
    expect(navActions('buildroom', none)).toEqual({ left: 'orbit', middle: 'zoom', right: 'pan' });
    expect(navActions('solidworks', none).middle).toBe('orbit');
    expect(navActions('solidworks', ctrl).middle).toBe('pan');
    expect(navActions('solidworks', shift).middle).toBe('zoom');
    expect(navActions('blender', shift).middle).toBe('pan');
    expect(navActions('blender', cmd).middle).toBe('zoom');
    expect(navActions('fusion', none).middle).toBe('pan');
    expect(navActions('fusion', shift).middle).toBe('orbit');
    for (const p of ['solidworks', 'blender', 'fusion'] as const) { expect(navActions(p, none).left).toBe('none'); expect(leftOrbits(p)).toBe(false); }
    expect(leftOrbits('buildroom')).toBe(true);
  });

  it('compensates for OrbitControls swapping rotate and pan under a modifier', () => {
    // OrbitControls turns ROTATE into pan and PAN into rotate while Ctrl/Cmd/Shift is down
    const effective = (v: MOUSE | null, mod: boolean) => v === null ? 'none' : v === MOUSE.DOLLY ? 'zoom' : (v === MOUSE.ROTATE) !== mod ? 'orbit' : 'pan';
    for (const p of ['buildroom', 'solidworks', 'blender', 'fusion'] as const) for (const m of [none, shift, ctrl, cmd]) {
      const b = orbitButtons(p, m), want = navActions(p, m), mod = m !== none;
      expect([effective(b.LEFT, mod), effective(b.MIDDLE, mod), effective(b.RIGHT, mod)]).toEqual([want.left, want.middle, want.right]);
    }
    expect(MOUSE.ROTATE).toBe(0); expect(MOUSE.DOLLY).toBe(1); expect(MOUSE.PAN).toBe(2);
  });
});
