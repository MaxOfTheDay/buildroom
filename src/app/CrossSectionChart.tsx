import { useEffect, useMemo, useState } from 'react';
import { useSettings } from '../core/settings';
import { fmtArea, fmtLen, fmtLength, metricText } from '../core/units';
import { useScene } from '../core/model/store';
import { useStats } from '../core/place/stats';
import { effectiveVolume } from '../machines';
import { useBuildMetrics } from './BuildMetrics';
import { Field, Note, Section } from '../ui/components/panel';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { sectionAtHeight, sectionStore, setPlane, setProbe, useSection } from './section';
import { startDrag } from '../ui/pointer-drag';

const W = 280, H = 200, PAD_L = 34, PAD_B = 20, PAD_T = 8, PAD_R = 10;
const NICE = [1, 2, 2.5, 5];
/** A layer whose area differs from the one below by more than this share of the plate (percentage points) is marked. */
export const JUMP_PCT = 2;

/** A round step that splits `span` into at most `n` parts. */
function niceStep(span: number, n: number) {
  const raw = span / n, p = 10 ** Math.floor(Math.log10(raw));
  return (NICE.find((m) => m * p >= raw) ?? 10) * p;
}

export type HeightRange = 'parts' | 'volume';

/**
 * Part cross-section per layer, build direction up (height on the vertical axis, like the build). Each layer is
 * drawn as a flat step (its mean area over the slice), widths in % of the plate where the volume is known, so
 * the axis reads in the same unit as "Peak cross-section". Hovering a layer shows that height in the 3D view;
 * a press (or Enter) cuts the view there with the section view and a drag moves the cut (startDrag: Esc or a lost
 * pointer puts the section back as it was); ↑/↓ move a layer, Shift 10. With parts selected, their
 * layers are drawn in the accent over the rest of the build in grey. Steps where the area changes by more than
 * JUMP_PCT of the plate from one layer to the next are drawn in the warning colour (sudden changes in sintered area).
 */
function CrossSectionChart() {
  const cs = useStats((s) => s.crossSection);
  useSettings((s) => s.displayUnits);
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const vol = effectiveVolume(machine, build.machineOverrides.buildVolume);
  const plate = vol.known ? (vol.shape === 'cylinder' ? Math.PI * (vol.size.x / 2) ** 2 : vol.size.x * vol.size.y) : 0;
  const selection = useScene((s) => s.selection);
  const selParts = useMemo(() => [...new Set(selection.map((id) => build.instances[id]?.partId).filter((p): p is string => !!p))].sort(), [selection, build]);
  const cut = useSection((s) => (s.open && s.axes.z.on ? s.axes.z.pos : undefined));
  const [range, setRange] = useState<HeightRange>('parts');
  const [hover, setHover] = useState<number | undefined>();
  const fresh = cs && cs.build === build ? cs : undefined;
  const whole = range === 'volume' && vol.known;
  const geom = useMemo(() => {
    if (!fresh || !fresh.areas.length) return undefined;
    const { areas, step } = fresh;
    const used = areas.length * step;
    const peakK = areas.reduce((m, a, k) => (a > areas[m] ? k : m), 0);
    const val = (a: number) => (plate ? (100 * a) / plate : a / 100); // % of plate, or cm² without a volume
    const peak = Math.max(val(areas[peakK]), 0.1);
    const xTick = niceStep(peak, 3);
    const xMax = xTick * Math.ceil(peak / xTick);
    const top = whole ? vol.size.z : Math.max(step, niceStep(used, 4) * Math.ceil(used / niceStep(used, 4)));
    const yTick = niceStep(top, 4);
    const x = (a: number) => PAD_L + (val(a) / xMax) * (W - PAD_L - PAD_R);
    const y = (z: number) => H - PAD_B - (z / top) * (H - PAD_B - PAD_T);
    const steps = (as: ArrayLike<number>) => {
      let d = `M${x(0)},${y(0)}`;
      for (let k = 0; k < as.length; k++) d += `L${x(as[k]).toFixed(1)},${y(k * step).toFixed(1)}L${x(as[k]).toFixed(1)},${y((k + 1) * step).toFixed(1)}`;
      return { outline: d, fill: `${d}L${x(0)},${y(as.length * step)}Z` };
    };
    const { outline, fill } = steps(areas);
    // the selected parts' share of each layer
    const parts = selParts.flatMap((p) => (fresh.groups?.[p] ? [fresh.groups[p]] : []));
    const band = parts.length ? Float32Array.from(areas, (_, k) => parts.reduce((t, g) => t + g[k], 0)) : undefined;
    const bandPath = band && steps(band);
    let bandLo = -1, bandHi = -1;
    band?.forEach((a, k) => { if (a > 1e-3) { if (bandLo < 0) bandLo = k; bandHi = k; } });
    // jumps: layer k differs from layer k − 1 by more than JUMP_PCT of the plate
    const jumps: { k: number; pct: number }[] = [];
    if (plate) for (let k = 1; k < areas.length; k++) { const pct = (100 * (areas[k] - areas[k - 1])) / plate; if (Math.abs(pct) > JUMP_PCT) jumps.push({ k, pct }); }
    const xTicks: number[] = []; for (let v = 0; v <= xMax + 1e-9; v += xTick) xTicks.push(v);
    const yTicks: number[] = []; for (let v = 0; v <= top + 1e-9; v += yTick) yTicks.push(v);
    return { outline, fill, band, bandPath, bandLo, bandHi, jumps, used, top, x, y, step, areas, peakK, xMax, xTicks, yTicks, val };
  }, [fresh, plate, whole, vol.size.z, selParts]);
  // the 3D view follows the hovered layer; leaving Place (unmount) clears it
  useEffect(() => setProbe(hover !== undefined && geom ? (hover + 0.5) * geom.step : undefined), [hover, geom]);
  useEffect(() => () => setProbe(undefined), []);
  if (!geom) return <Note>{cs ? 'Measuring cross-sections…' : 'Cross-sections appear once parts are placed.'}</Note>;
  const k = hover;
  const unit = plate ? '%' : 'cm²';
  const amount = (a: number) => (plate ? `${((100 * a) / plate).toFixed(1)} % of plate · ${fmtArea(a, 0)}` : fmtArea(a, 0));
  const layerAt = (clientY: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const z = (1 - ((clientY - r.top) / r.height * H - PAD_T) / (H - PAD_B - PAD_T)) * geom.top;
    const i = Math.floor(z / geom.step);
    return i >= 0 && i < geom.areas.length ? i : undefined;
  };
  const move = (dk: number) => {
    const s = sectionStore.getState();
    if (s.open && s.axes.z.on) { setPlane('z', { pos: Math.round((s.axes.z.pos + dk * geom.step) * 10) / 10 }); return; }
    setHover(Math.max(0, Math.min(geom.areas.length - 1, (k ?? geom.peakK) + dk)));
  };
  const jumpAt = k !== undefined ? geom.jumps.find((j) => j.k === k) : undefined;
  const bandName = selParts.length === 1 ? build.parts[selParts[0]]?.name ?? 'Selected part' : `${selParts.length} parts`;
  const bandText = (a: number) => (plate ? `${((100 * a) / plate).toFixed(1)} %` : fmtArea(a, 0));
  const valueText = k !== undefined ? `${fmtLen(k * geom.step, 0)}–${fmtLength((k + 1) * geom.step, 0)}: ${amount(geom.areas[k])}` : undefined;
  const ySpan = (H - PAD_B - PAD_T);
  return (
    <figure className={`xsection${geom.band ? ' has-band' : ''}`} aria-label="Part cross-section per layer">
      {vol.known && (
        <ToggleGroup type="single" variant="outline" size="sm" aria-label="Height shown" value={range} className="xsection-range"
          onValueChange={(v) => { if (v) setRange(v as HeightRange); }}>
          <ToggleGroupItem value="parts">Parts</ToggleGroupItem>
          <ToggleGroupItem value="volume">Whole volume</ToggleGroupItem>
        </ToggleGroup>
      )}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the graph itself picks a height (WAI-ARIA slider); a range input can't draw it */}
      <svg viewBox={`0 0 ${W} ${H}`} role="slider" tabIndex={0} aria-label="Layer height"
        aria-valuemin={0} aria-valuemax={Math.round(geom.used)} aria-valuenow={k !== undefined ? k * geom.step : undefined} aria-valuetext={valueText}
        onMouseLeave={() => setHover(undefined)}
        onBlur={() => setHover(undefined)}
        onMouseMove={(e) => setHover(layerAt(e.clientY, e.currentTarget))}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const el = e.currentTarget, before = sectionStore.getState();
          let at: number | undefined;
          const cutAt = (clientY: number) => {
            const i = layerAt(clientY, el);
            if (i !== undefined && i !== at) { at = i; sectionAtHeight((i + 0.5) * geom.step); }
          };
          cutAt(e.clientY);
          startDrag(e, {
            cursor: 'ns-resize',
            move: ({ event }) => { cutAt(event.clientY); setHover(layerAt(event.clientY, el)); },
            end: ({ cancelled }) => { if (cancelled) sectionStore.setState(before, true); },
          });
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
          else if (e.key === 'Enter' && k !== undefined) { e.preventDefault(); sectionAtHeight((k + 0.5) * geom.step); }
          else if (e.key === 'Escape' && k !== undefined) { e.stopPropagation(); setHover(undefined); }
        }}>
        {geom.xTicks.map((v) => <line key={`gx${v}`} className="grid" x1={geom.x(plate ? (v * plate) / 100 : v * 100)} x2={geom.x(plate ? (v * plate) / 100 : v * 100)} y1={PAD_T} y2={H - PAD_B} />)}
        <path className="area" d={geom.fill} />
        <path className="line" d={geom.outline} />
        {geom.bandPath && <path className="band" d={geom.bandPath.fill} />}
        {geom.bandPath && <path className="band-line" d={geom.bandPath.outline} />}
        {geom.jumps.map(({ k: j }) => <line key={`j${j}`} className="jump" x1={geom.x(geom.areas[j - 1])} x2={geom.x(geom.areas[j])} y1={geom.y(j * geom.step)} y2={geom.y(j * geom.step)} />)}
        <line className="axis" x1={PAD_L} y1={H - PAD_B} x2={W - PAD_R} y2={H - PAD_B} />
        <line className="axis" x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={H - PAD_B} />
        {geom.yTicks.map((v) => <text key={`ty${v}`} className="tick" x={PAD_L - 8} y={geom.y(v)} textAnchor="end" dominantBaseline="middle">{fmtLen(v, 0)}</text>)}
        {geom.xTicks.map((v, i) => <text key={`tx${v}`} className="tick" x={geom.x(plate ? (v * plate) / 100 : v * 100)} y={H - 5} textAnchor={i === geom.xTicks.length - 1 ? 'end' : 'middle'}>{`${+v.toFixed(2)}${i === geom.xTicks.length - 1 ? ` ${unit}` : ''}`}</text>)}
        <circle className="peak" r={3} cx={geom.x(geom.areas[geom.peakK])} cy={geom.y((geom.peakK + 0.5) * geom.step)} />
        {cut !== undefined && cut >= 0 && cut <= geom.top && <line className="cut" x1={PAD_L} x2={W - PAD_R} y1={geom.y(cut)} y2={geom.y(cut)} />}
        {k !== undefined && <rect className="hover" x={PAD_L} width={W - PAD_L - PAD_R} y={geom.y((k + 1) * geom.step)} height={Math.max(1, geom.y(k * geom.step) - geom.y((k + 1) * geom.step))} />}
        <rect x={PAD_L} y={PAD_T} width={W - PAD_L - PAD_R} height={ySpan} fill="transparent" />
      </svg>
      <figcaption className="ui-note">{k !== undefined
        ? <><b>{fmtLen(k * geom.step, 0)}–{fmtLength((k + 1) * geom.step, 0)}</b> · {amount(geom.areas[k])}
          {geom.band && <> · {bandName} {bandText(geom.band[k])}</>}
          {jumpAt && <> · <span className="xsection-jump">{jumpAt.pct > 0 ? '+' : '−'}{Math.abs(jumpAt.pct).toFixed(1)} % from the layer below</span></>}</>
        : geom.band
          ? geom.bandLo >= 0 ? <><b>{bandName}</b> · {fmtLen(geom.bandLo * geom.step, 0)}–{fmtLength((geom.bandHi + 1) * geom.step, 0)}</> : <><b>{bandName}</b> · not measured yet</>
          : vol.known ? `Part area per layer · ${fmtLength(geom.used, 0)} of ${fmtLength(vol.size.z, 0)} high` : 'Part area per layer, by height'}</figcaption>
    </figure>
  );
}

/** Place panel: the detail behind the top bar numbers (which stay up there only). The top bar metrics open it. */
export function BuildSection() {
  const metrics = useBuildMetrics().filter((m) => m.detail);
  useSettings((s) => s.displayUnits);
  if (!metrics.length) return null;
  return (
    <Section title="Build detail" id="build-section" tabIndex={-1}
      hint={`The graph shows how much of the plate the parts cover in each layer. Hover a layer to see it in the 3D view, click to cut the view there; ↑ and ↓ move a layer. Selected parts show in colour. Amber steps mark layers whose area changes by more than ${JUMP_PCT} % of the plate from the layer below: sudden changes in sintered area heat the bed unevenly and can warp parts.`}>
      {metrics.map((m) => <Field key={m.id} label={m.label} wide>{metricText(m)}</Field>)}
      <CrossSectionChart />
    </Section>
  );
}
