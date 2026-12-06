import { OffscreenShow } from './OffscreenShow';
import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { useScene } from '../core/model/store';
import { startPreview } from '../core/commands/preview';
import { meshes } from '../geometry/client';
import { cutPieces, SIDE, type CutAxis, type CutKeep } from '../core/commands/ops/cut';
import { partAxisFor, sameAxes } from '../core/model/axes';
import { Field, Note, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { fmtLength, fmtLengths } from '../core/units';
import { useSettings } from '../core/settings';
import { useIssues } from '../core/issues/store';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { applyTool, cancelTool, useToolPreview, usePreviewDropped, shouldRedraw } from './tool-preview';
import { setCutMark } from './tool-marks';
import type { Vec3 } from '../core/model/types';

const K: Record<CutAxis, number> = { x: 0, y: 1, z: 2 };
type Size = { side: 'below' | 'above'; size: number[]; meshId: string; offset?: Vec3 };

/**
 * Cut the selected part with a plane across X, Y or Z of the build, as the copy the tool opened on sits (a turned
 * copy's "Z" is still height and "Top" still up; the command works in part coordinates), as a ToolPanel: the preview is live from
 * the moment the tool opens and follows every change; the pieces' sizes show under the settings, a piece thinner than
 * the minimum wall is named; Apply or Enter commits, Cancel or Esc goes back.
 */
export function CutSection() {
  useSettings((s) => s.displayUnits);
  const selection = useScene((s) => s.selection);
  const instances = useScene((s) => s.build.instances);
  const parts = useScene((s) => s.build.parts);
  const minWall = useIssues((s) => s.minWall);
  const preview = useToolPreview('cut');
  const partIds = [...new Set(selection.map((i) => instances[i]?.partId).filter(Boolean))] as string[];
  const part = partIds.length === 1 ? parts[partIds[0]] : undefined;
  const b = part && meshes.info(part.meshId)?.bounds;
  // the copy the panel speaks for: the first selected copy of the part
  const copy = part ? selection.map((i) => instances[i]).find((i) => i?.partId === part.id) : undefined;
  const t = copy?.transform;
  // `axis` is the build axis; the plane's position is its distance from the copy's low side along it
  const [axis, setAxis] = useState<CutAxis>('z');
  const [at, setAt] = useState(0);
  const [keep, setKeep] = useState<CutKeep>('both');
  const [cut, setCut] = useState<{ key: string; pieces: Size[] }>();
  const map = (a: CutAxis) => (t ? partAxisFor(t, a) : { axis: a, flip: false, square: true });
  const m = map(axis);
  const size = (a: CutAxis) => { const k = K[map(a).axis]; return b ? b.max[k] - b.min[k] : 0; };
  const mid = (a: CutAxis) => +(size(a) / 2).toFixed(2);
  // build terms → the command's part terms
  const params = (a: CutAxis, d: number, k: CutKeep) => {
    const mm = map(a), j = K[mm.axis];
    const offset = b ? (mm.flip ? b.max[j] - d : b.min[j] + d) : d;
    const partKeep: CutKeep = k === 'both' ? 'both' : mm.flip ? (k === 'below' ? 'above' : 'below') : k;
    return { partId: part?.id ?? '', axis: mm.axis, offset: +offset.toFixed(4), keep: partKeep, view: { axis: a, flip: mm.flip, at: d } };
  };
  const offset = params(axis, at, keep).offset;

  // the preview is live: it starts with the tool (plane through the middle) and follows every setting
  const show = (a: CutAxis, d: number, k: CutKeep) => {
    const lim = Math.min(Math.max(d, 0), size(a)); // the field's range; the preview always shows the value in the field
    setAxis(a); setAt(lim); setKeep(k);
    if (part) void startPreview('parts.cut', params(a, lim, k));
  };
  useEffect(() => { if (part && b) show('z', mid('z'), 'both'); }, [part?.meshId]); // eslint-disable-line react-hooks/exhaustive-deps
  // a change to the build drops the preview (preview.ts): draw it again from the fields, or Apply has nothing to apply
  const dropped = usePreviewDropped('cut');
  useEffect(() => { if (dropped && part && b && shouldRedraw('cut')) void startPreview('parts.cut', params(axis, at, keep)); }, [dropped]); // eslint-disable-line react-hooks/exhaustive-deps
  // the pieces' sizes come from the same (cached) cut the preview draws
  const cutKey = `${part?.meshId}:${m.axis}:${offset}`;
  const pieces = cut?.key === cutKey ? cut.pieces : undefined;
  useEffect(() => {
    let live = true;
    if (part) void cutPieces(part.meshId, m.axis, offset).then((r) => {
      if (!live || !r || r.pieces.length < 2) return;
      setCut({ key: cutKey, pieces: r.pieces.map((p) => { const pb = meshes.info(p.meshId)?.bounds; return { side: p.side, meshId: p.meshId, offset: p.offset, size: pb ? pb.max.map((v, k) => v - pb.min[k]) : [0, 0, 0] }; }) });
    }).catch(() => {});
    return () => { live = false; };
  }, [part?.meshId, m.axis, offset]); // eslint-disable-line react-hooks/exhaustive-deps

  // the plane, its handle and the piece that goes, in the view (tool-marks.ts); the handle moves the plane through `show`
  const partSide = (k: CutKeep): 'above' | 'below' => (k === 'both' ? 'below' : m.flip ? (k === 'below' ? 'above' : 'below') : k);
  // keeping the top drops it to the copy's base, so the bottom's ghost in place would sit on it: the plane says enough then
  const gone = keep !== 'both' && !(axis === 'z' && keep === 'above') ? pieces?.find((p) => p.side !== partSide(keep)) : undefined;
  const markKey = part && b && t ? `${part.id}|${part.meshId}|${Array.from(t).join(',')}|${axis}|${at}|${keep}|${gone?.meshId}` : '';
  useEffect(() => {
    if (!part || !b || !t) { setCutMark(undefined); return; }
    setCutMark({ partId: part.id, transform: t, bounds: b, partAxis: K[m.axis] as 0 | 1 | 2, axis, flip: m.flip, at, size: size(axis), gone: gone && { meshId: gone.meshId, offset: gone.offset ?? [0, 0, 0] }, commit: (v) => show(axis, v, keep) });
  }, [markKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setCutMark(undefined), []);

  if (!partIds.length) return null;
  if (!part || !b) return <ToolPanel onApply={() => {}} onCancel={cancelTool} applyDisabled status="Select copies of one part to cut it."><Section title="Cut part" titleHidden><Note>Select copies of one part to cut it.</Note></Section></ToolPanel>;

  // piece facts in build terms: the side as the copy sits, sizes in build order
  const worldSide = (side: 'above' | 'below') => (m.flip ? (side === 'above' ? 'below' : 'above') : side);
  const worldSize = (sz: number[]) => (['x', 'y', 'z'] as const).map((a) => sz[K[map(a).axis]]);
  const shown = (pieces ?? []).filter((p) => keep === 'both' || worldSide(p.side) === keep).map((p) => ({ name: SIDE[axis][worldSide(p.side)], size: worldSize(p.size), thick: p.size[K[m.axis]], low: worldSide(p.side) === 'below' }))
    .sort((x, y) => Number(y.low) - Number(x.low));
  const thin = shown.filter((p) => p.thick < minWall);
  const status = !preview ? undefined : preview.message;
  // copies of the part turned another way get the same cut in part terms, so it runs across another build axis on them
  const turnedOther = t ? Object.values(instances).filter((i) => i.partId === part.id && !sameAxes(i.transform, t)).length : 0;
  return (
    <ToolPanel notice={<OffscreenShow />} status={status} busy={!!preview?.loading} applyDisabled={!preview} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Cut part" titleHidden hint={`Splits ${part.name} along a plane, for parts that do not fit or need separate orientations. Every copy is cut; keep one side to trim the part instead.`}>
        <Field label="Across" labelId="cut-axis" wide>
          <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="cut-axis" value={axis} onValueChange={(v) => { if (v) show(v as CutAxis, mid(v as CutAxis), keep); }}>
            {(['x', 'y', 'z'] as const).map((a) => <ToggleGroupItem key={a} value={a}>{a.toUpperCase()}</ToggleGroupItem>)}
          </ToggleGroup>
        </Field>
        <Field label={`Plane at ${axis.toUpperCase()}`} note={`${fmtLength(0)} to ${fmtLength(size(axis))} from the ${SIDE[axis].below}`}>
          <LengthField label={`Cut plane position along ${axis.toUpperCase()}`} value={at} digits={2} step={1} min={0} max={size(axis)} onCommit={(v) => show(axis, v, keep)} />
        </Field>
        <Field label="Keep" labelId="cut-keep" wide>
          <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="cut-keep" value={keep} onValueChange={(v) => { if (v) show(axis, offset, v as CutKeep); }}>
            <ToggleGroupItem value="both">Both</ToggleGroupItem>
            <ToggleGroupItem value="below">{cap(SIDE[axis].below)}</ToggleGroupItem>
            <ToggleGroupItem value="above">{cap(SIDE[axis].above)}</ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </Section>
      <Section title="Pieces">
        {shown.length ? shown.map((p) => <Field key={p.name} label={cap(p.name)} wide>{fmtLengths(p.size)}</Field>) : <Note>Cutting…</Note>}
        {thin.map((p) => <Note key={p.name}>The {p.name} piece is only {fmtLength(p.thick, 2)} thick, under the {fmtLength(minWall, 1)} minimum wall.</Note>)}
        {!m.square && <Note>This copy is turned at an angle: the cut runs across the part's own {m.axis.toUpperCase()}, closest to the build's {axis.toUpperCase()}.</Note>}
        {turnedOther > 0 && <Note>{turnedOther} {turnedOther === 1 ? 'copy is' : 'copies are'} turned another way: the same cut runs across another axis there.</Note>}
      </Section>
    </ToolPanel>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
