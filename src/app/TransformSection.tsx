import { useState } from 'react';
import { fmtLengths, fmtVolume } from '../core/units';
import { useSettings } from '../core/settings';
import type { Id, Vec3 } from '../core/model/types';
import { useScene, run, scene } from '../core/model/store';
import { meshes } from '../geometry/client';
import { instanceBounds, unionBox } from '../core/model/bounds';
import { compose, decompose, translate } from '../core/model/mat4';
import { NumberField } from '../ui/components/number-field';
import { LengthField } from './LengthField';
import { ArrowDownToDot, ArrowDownToLine, ChevronRight, Lock, LockOpen, RotateCw } from 'lucide-react';
import { actionState, runAction, useActionContext } from './actions';
import { useDrawerRequest } from './drawer';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/components/collapsible';
import { Action } from './Action';
import { partLabel } from '../core/model/diff';
import { Checkbox } from '../ui/components/checkbox';
import { Hint } from '../ui/components/hint';
import { Label } from '../ui/components/label';

const AX = ['X', 'Y', 'Z'] as const;

/** Numeric transform for the selection: every gizmo transform has numeric input next to it (CLAUDE.md §8). */
export function TransformSection({ lockable = false }: { lockable?: boolean }) {
  const selection = useScene((s) => s.selection);
  const build = useScene((s) => s.build);
  const [uniform, setUniform] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const { mode } = useDrawerRequest();
  const ids = selection.filter((id) => build.instances[id]);
  if (!ids.length) return null;

  const boxes = ids.map((id) => { const i = build.instances[id]; return instanceBounds(meshes.info(build.parts[i.partId]?.meshId), i.transform); }).filter((b) => !!b);
  const box = unionBox(boxes);
  const size = box ? box.max.map((v, k) => v - box.min[k]) : [0, 0, 0];
  const single = ids.length === 1 ? build.instances[ids[0]] : undefined;
  const part = single ? build.parts[single.partId] : undefined;
  const trs = single ? decompose(single.transform) : undefined;
  const copyScaled = !!trs && trs.scale.some((v) => Math.abs(v - 1) > 1e-4);
  const locked = ids.some((id) => build.instances[id].locked);
  const allLocked = ids.every((id) => build.instances[id].locked);

  const setTrs = (cmd: string, patch: (t: NonNullable<typeof trs>) => void) => {
    if (!single || !trs) return;
    const t = { position: [...trs.position] as Vec3, rotationDeg: [...trs.rotationDeg] as Vec3, scale: [...trs.scale] as Vec3 };
    patch(t);
    void run(cmd, { transforms: { [single.id]: Array.from(compose(t)) } });
  };
  /** Multi-selection: move the whole selection so its box centre (Z: bottom) lands on the value. */
  const moveGroup = (k: number, v: number) => {
    if (!box) return;
    const cur = k === 2 ? box.min[2] : (box.min[k] + box.max[k]) / 2;
    const d: Vec3 = [0, 0, 0]; d[k] = v - cur;
    const b = scene.getState().build;
    const transforms: Record<Id, number[]> = {};
    for (const id of ids) transforms[id] = Array.from(translate(b.instances[id].transform, d));
    void run('instances.move', { transforms });
  };

  return (
    <>
      <section>
        <h2>Transform</h2>
        {locked && <p className="muted">Locked parts in the selection are not changed.</p>}
        <div className="xyz" aria-hidden="true"><span /><span>X</span><span>Y</span><span>Z</span></div>
        {single && trs ? (
          <>
            <Row label="Position" unit="mm" values={trs.position} onSet={(k, v) => setTrs('instances.move', (t) => { t.position[k] = v; })} />
            <Row label="Rotation" unit="°" values={trs.rotationDeg} step={15} onSet={(k, v) => setTrs('instances.rotate', (t) => { t.rotationDeg[k] = v; })} />
            {mode === 'rotate' && <TurnRow />}
            {/* Scale normally means the part (Scale part, every copy). A copy scaled on its own is rare and usually a
                mistake in powder bed work, so it sits closed under Advanced and says so when used. */}
            <Collapsible open={advanced || copyScaled} onOpenChange={setAdvanced}>
              <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <ChevronRight className={`size-3.5 transition-transform ${advanced || copyScaled ? 'rotate-90' : ''}`} />Advanced: scale this copy only
              </CollapsibleTrigger>
              <CollapsibleContent className="flex flex-col gap-2 pt-2">
                <Row label="Scale" unit="%" values={trs.scale.map((s) => s * 100) as Vec3} step={1} min={0.1} onSet={(k, v) => setTrs('instances.scale', (t) => {
                  if (uniform) { const f = v / 100 / t.scale[k]; t.scale = t.scale.map((s) => s * f) as Vec3; } else t.scale[k] = v / 100;
                })} />
                <div className="flex items-center gap-2"><Checkbox id="uniform-scale" checked={uniform} onCheckedChange={(c) => setUniform(c === true)} /><Label htmlFor="uniform-scale" className="text-xs font-normal text-muted-foreground">Uniform scale</Label></div>
                {copyScaled ? <p className="muted">This copy is scaled differently from the other copies.</p> : <Hint label="About per-copy scale">To change the size of every copy (shrinkage, units), use Scale part (R).</Hint>}
              </CollapsibleContent>
            </Collapsible>
          </>
        ) : box && (
          <>
            <Row label="Centre" unit="mm" values={[(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, box.min[2]]} onSet={moveGroup} />
            {mode === 'rotate' && <TurnRow />}
          </>
        )}
        <div className="toolrow">
          <Action variant="outline" size="sm" tip="Lower onto the plate" onClick={() => run('instances.dropToFloor')}><ArrowDownToLine />Drop to plate</Action>
          <LayFlatButton />
          {lockable && <Action variant="outline" size="sm" tip={allLocked ? 'Let auto-nest and arrange move these copies again' : 'Keep these copies where they are when nesting or arranging'} keys="L"
            onClick={() => run('instances.setLocked', { ids, locked: !allLocked })}>{allLocked ? <><LockOpen />Unlock</> : <><Lock />Lock</>}</Action>}
        </div>
      </section>
    </>
  );
}

/**
 * Rotate by intent, next to the free rings: a quarter turn about a world axis (each copy about its own centre,
 * bottom kept) and Lay flat (click the face that goes down). From the action registry, like the menu entries.
 */
function TurnRow() {
  const c = useActionContext();
  const turn = (axis: 'X' | 'Y' | 'Z') => {
    const st = actionState(`part.turn${axis}`, c);
    return st.visible && <Action key={axis} variant="outline" size="sm" tip={st.label} aria-label={st.label} onClick={() => runAction(st.id, c)}><RotateCw />{axis}</Action>;
  };
  return <div className="xyz"><span>Turn 90°</span>{turn('X')}{turn('Y')}{turn('Z')}</div>;
}

/** Lay flat: waits for a click on the face that goes down (pressed while it waits). */
function LayFlatButton() {
  const c = useActionContext();
  const st = actionState('part.layFlat', c);
  if (!st.visible) return null;
  return <Action variant="outline" size="sm" aria-pressed={!!st.pressed} tip={st.pressed ? 'Click the face that goes down (Esc cancels)' : 'Click a face of the part to put it down'}
    onClick={() => runAction(st.id, c)}><ArrowDownToDot />{st.pressed ? 'Click a face…' : st.label}</Action>;
}

function Row({ label, unit, values, onSet, step = 1, min }: { label: string; unit: string; values: Vec3 | number[]; onSet(k: number, v: number): void; step?: number; min?: number }) {
  return (
    <div className="xyz">
      <span>{label}</span>
      {AX.map((a, k) => unit === 'mm'
        ? <LengthField key={a} label={`${label} ${a}`} value={values[k]} step={step} min={min} onCommit={(v) => onSet(k, v)} />
        : <NumberField key={a} label={`${label} ${a} (${unit})`} unit={unit} value={values[k]} step={step} min={min} onCommit={(v) => onSet(k, v)} />)}
    </div>
  );
}

/** What is selected: one part's name, file and key numbers, or the size of a multi-selection. */
/** Name, size and mesh facts of the selection, for tool headers, tooltips and the status line. */
export function useSelectionSummary(): { title: string; size: string; facts: string[] } | undefined {
  const selection = useScene((s) => s.selection);
  useSettings((s) => s.displayUnits);
  const build = useScene((s) => s.build);
  const ids = selection.filter((id) => build.instances[id]);
  if (!ids.length) return undefined;
  const boxes = ids.map((id) => { const i = build.instances[id]; return instanceBounds(meshes.info(build.parts[i.partId]?.meshId), i.transform); }).filter((b) => !!b);
  const box = unionBox(boxes);
  const size = box ? box.max.map((v, k) => v - box.min[k]) : [0, 0, 0];
  const partIds = new Set(ids.map((id) => build.instances[id].partId));
  const part = partIds.size === 1 ? build.parts[[...partIds][0]] : undefined;
  const a = part?.analysis;
  const title = part ? `${partLabel(part.name)}${ids.length > 1 ? ` × ${ids.length}` : ''}` : `${ids.length} copies`;
  const facts = [
    part?.source.fileName,
    a && fmtVolume(a.volume),
    a && `${a.triangles.toLocaleString()} triangles`,
    a && (a.watertight ? 'closed' : `${a.openEdges} open edges`),
  ].filter((f): f is string => !!f);
  return { title, size: fmtLengths(size), facts };
}

