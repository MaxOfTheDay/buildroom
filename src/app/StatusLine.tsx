import { layFlatStore, useLayFlat } from './lay-flat';
import { scopeObject, selectionScope } from '../core/model/scope';
import { useEffect, useState } from 'react';
import { useScene } from '../core/model/store';
import { isEditStage } from '../core/stages/stages';
import { partLabel } from '../core/model/diff';
import { LoaderCircle } from 'lucide-react';
import { useIssues } from '../core/issues/store';
import { useDrawerRequest } from './drawer';
import type { Viewport } from '../viewport/viewport';
import { setHover as setPointerHover, clearPointerHover } from '../core/model/hover';
import type { Interaction } from '../viewport/interaction';

/**
 * What background checks are running, in one phrase ("Checking 2 parts · measuring walls"), or nothing.
 * The status line is the one place that says the app is working (design-system "Calm" rule 3); commands
 * over 200 ms have the job strip with Cancel instead.
 */
export function useActivity(): string | undefined {
  const pending = useIssues((s) => s.pending);
  const measuring = useIssues((s) => s.measuring);
  const placement = useIssues((s) => s.checkingPlacement);
  const parts = [pending > 0 && `checking ${pending} part${pending === 1 ? '' : 's'}`, measuring > 0 && 'measuring walls', placement && 'checking placement'].filter(Boolean) as string[];
  const text = parts.length ? parts.join(' · ') : undefined;
  // like the job strip, quick checks never flash: show only what has run for 250 ms
  const [ready, setReady] = useState(false);
  const running = !!text;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setReady(true), 250);
    return () => { clearTimeout(t); setReady(false); };
  }, [running]);
  return text && ready ? text[0].toUpperCase() + text.slice(1) : undefined;
}

/**
 * The line under the viewport is state, not a manual (docs/design-system.md, "Status line"): what is running in
 * the background, what the pointer is over, what is selected, and at most one hint for what a drag does in the
 * current mode. Keys live in tooltips, menus and the palette. Also makes the canvas keyboard-operable: arrows
 * turn the view, + and − zoom.
 */
export function StatusLine({ vp, inter }: { vp?: Viewport; inter?: Interaction }) {
  const build = useScene((s) => s.build);
  const selection = useScene((s) => s.selection);
  const editing = useScene((s) => isEditStage(s.stage));
  const [hover, setHover] = useState<string>();

  useEffect(() => {
    if (!vp || !inter) return;
    const el = vp.renderer.domElement;
    // Hover follows the pointer within a frame (docs/design-system.md, "Calm" latency: direct manipulation = 1 frame):
    // one pick per animation frame, at the latest pointer position, run at the start of the viewport's own frame so
    // the hover it sets is drawn in that same frame (a separate rAF drew it one frame later: ?bench hover 54 ms).
    // A pick is a BVH ray (src/viewport/pick.ts), well under a millisecond; a pick that changes nothing draws nothing.
    let at: { x: number; y: number } | undefined;
    const offFrame = vp.addBeforeRender(() => {
      if (!at) return;
      const id = inter.pick(at.x, at.y, true);
      at = undefined;
      setHover(id);
      setPointerHover({ instance: id });
    });
    const onMove = (e: PointerEvent) => {
      if (e.buttons) { at = undefined; clearPointerHover(); return; } // dragging: orbit, pan or gizmo
      if (layFlatStore.getState().picking) { at = undefined; setHover(undefined); clearPointerHover(); return; } // the face is marked, not the copy
      at = { x: e.clientX, y: e.clientY };
      vp.nextFrame();
    };
    const onLeave = () => { at = undefined; setHover(undefined); clearPointerHover(); };
    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 45 : 15;
      const k = e.key;
      if (k === 'ArrowLeft') vp.orbitBy(-step, 0);
      else if (k === 'ArrowRight') vp.orbitBy(step, 0);
      else if (k === 'ArrowUp') vp.orbitBy(0, -step);
      else if (k === 'ArrowDown') vp.orbitBy(0, step);
      else if (k === '+' || k === '=') vp.zoomBy(0.8);
      else if (k === '-' || k === '_') vp.zoomBy(1.25);
      else return;
      e.preventDefault();
    };
    el.tabIndex = 0;
    // Ring only when Tab brought focus here. :focus-visible also lights up after a click followed by any key
    // (W, Ctrl+Z…), which framed the whole viewport in blue while working with the mouse.
    let tabbed = false;
    const onWinKey = (e: KeyboardEvent) => { if (e.key === 'Tab') tabbed = true; };
    const onFocus = () => { if (tabbed) el.dataset.kbdFocus = ''; tabbed = false; };
    const onBlur = () => { delete el.dataset.kbdFocus; };
    const onDown = () => { delete el.dataset.kbdFocus; tabbed = false; };
    window.addEventListener('keydown', onWinKey, true);
    el.addEventListener('focus', onFocus);
    el.addEventListener('blur', onBlur);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('keydown', onKey);
    return () => { offFrame(); window.removeEventListener('keydown', onWinKey, true); el.removeEventListener('focus', onFocus); el.removeEventListener('blur', onBlur); el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave); el.removeEventListener('keydown', onKey); };
  }, [vp, inter]);

  const ids = selection.filter((id) => build.instances[id]);
  const nameOf = (id: string) => partLabel(build.parts[build.instances[id]?.partId]?.name ?? '');
  // the same words as the part card and the history: "Copy 2 of Bauble", "Bauble (12 copies)", "5 copies"
  const obj = scopeObject(selectionScope(build, ids));
  const what = ids.length ? `${obj[0].toUpperCase()}${obj.slice(1)} selected` : 'Nothing selected';
  const { mode, tool } = useDrawerRequest();
  // the one hint: what a drag on the selection does in this mode (it changes with the mode, so it is worth saying)
  const hint = editing && !tool && ids.length ? (mode === 'rotate' ? 'Drag a ring to turn' : 'Drag the part to slide it · Ctrl snaps 10 mm') : '';
  const picking = useLayFlat((s) => s.picking);
  const hovering = hover && build.instances[hover] && !ids.includes(hover) ? nameOf(hover) : undefined;

  // the canvas is announced with what it shows
  useEffect(() => { vp?.renderer.domElement.setAttribute('aria-label', `3D view. ${what}. Arrow keys turn the view, plus and minus zoom.`); }, [vp, what]);

  const activity = useActivity();
  if (picking) return <div className="vp-hint"><b>Lay flat</b><span className="vp-hint-tip">Esc cancels</span></div>;
  return <div className="vp-hint">{activity && <output className="vp-activity"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" />{activity}</output>}{hovering ? <b>{hovering}</b> : ids.length > 0 && <><b>{what}</b>{hint && <span className="vp-hint-tip">{hint}</span>}</>}</div>;
}
