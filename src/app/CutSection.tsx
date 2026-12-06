import { useEffect, useState } from 'react';
import { LengthField } from './LengthField';
import { useScene } from '../core/model/store';
import { startPreview } from '../core/commands/preview';
import { meshes } from '../geometry/client';
import { cutPieces, SIDE, type CutAxis, type CutKeep } from '../core/commands/ops/cut';
import { Field, Note, Section } from '../ui/components/panel';
import { ToolPanel } from '../ui/components/tool-panel';
import { fmtLength, fmtLengths } from '../core/units';
import { useSettings } from '../core/settings';
import { useIssues } from '../core/issues/store';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { applyTool, cancelTool, useToolPreview } from './tool-preview';

const K: Record<CutAxis, number> = { x: 0, y: 1, z: 2 };
type Size = { side: 'below' | 'above'; size: number[] };

/**
 * Cut the selected part with a plane across X, Y or Z (part coordinates), as a ToolPanel: the preview is live from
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
  const [axis, setAxis] = useState<CutAxis>('z');
  const [offset, setOffset] = useState(0);
  const [keep, setKeep] = useState<CutKeep>('both');
  const [cut, setCut] = useState<{ key: string; pieces: Size[] }>();
  const mid = (a: CutAxis) => (b ? +((b.min[K[a]] + b.max[K[a]]) / 2).toFixed(2) : 0);

  // the preview is live: it starts with the tool (plane through the middle) and follows every setting
  const show = (a: CutAxis, o: number, k: CutKeep) => {
    setAxis(a); setOffset(o); setKeep(k);
    if (part) void startPreview('parts.cut', { partId: part.id, axis: a, offset: o, keep: k });
  };
  useEffect(() => { if (part && b) show('z', mid('z'), 'both'); }, [part?.meshId]); // eslint-disable-line react-hooks/exhaustive-deps
  // the pieces' sizes come from the same (cached) cut the preview draws
  const cutKey = `${part?.meshId}:${axis}:${offset}`;
  const pieces = cut?.key === cutKey ? cut.pieces : undefined;
  useEffect(() => {
    let live = true;
    if (part) void cutPieces(part.meshId, axis, offset).then((r) => {
      if (!live || !r || r.pieces.length < 2) return;
      setCut({ key: cutKey, pieces: r.pieces.map((p) => { const pb = meshes.info(p.meshId)?.bounds; return { side: p.side, size: pb ? pb.max.map((v, k) => v - pb.min[k]) : [0, 0, 0] }; }) });
    }).catch(() => {});
    return () => { live = false; };
  }, [part?.meshId, axis, offset]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!partIds.length) return null;
  if (!part || !b) return <ToolPanel onApply={() => {}} onCancel={cancelTool} applyDisabled status="Select copies of one part to cut it."><Section title="Cut part" titleHidden><Note>Select copies of one part to cut it.</Note></Section></ToolPanel>;

  const lo = b.min[K[axis]], hi = b.max[K[axis]];
  const shown = (pieces ?? []).filter((p) => keep === 'both' || p.side === keep);
  const thin = shown.filter((p) => p.size[K[axis]] < minWall);
  const status = !preview ? undefined : preview.message;
  return (
    <ToolPanel status={status} busy={!!preview?.loading} applyDisabled={!preview} onApply={() => void applyTool()} onCancel={cancelTool}>
      <Section title="Cut part" titleHidden hint={`Splits ${part.name} along a plane, for parts that do not fit or need separate orientations. Every copy is cut; keep one side to trim the part instead.`}>
        <Field label="Across" labelId="cut-axis" wide>
          <ToggleGroup type="single" variant="outline" size="sm" aria-labelledby="cut-axis" value={axis} onValueChange={(v) => { if (v) show(v as CutAxis, mid(v as CutAxis), keep); }}>
            {(['x', 'y', 'z'] as const).map((a) => <ToggleGroupItem key={a} value={a}>{a.toUpperCase()}</ToggleGroupItem>)}
          </ToggleGroup>
        </Field>
        <Field label={`Plane at ${axis.toUpperCase()}`} note={`${fmtLength(lo)} to ${fmtLength(hi)}`}>
          <LengthField size="sm" label={`Cut plane position along ${axis.toUpperCase()}`} value={offset} digits={2} step={1} min={lo} max={hi} onCommit={(v) => show(axis, v, keep)} />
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
        {shown.length ? shown.map((p) => <Field key={p.side} label={cap(SIDE[axis][p.side])} wide>{fmtLengths(p.size)}</Field>) : <Note>Cutting…</Note>}
        {thin.map((p) => <Note key={p.side}>The {SIDE[axis][p.side]} piece is only {fmtLength(p.size[K[axis]], 2)} thick, under the {fmtLength(minWall, 1)} minimum wall.</Note>)}
      </Section>
    </ToolPanel>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
