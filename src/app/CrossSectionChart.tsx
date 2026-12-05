import { useMemo, useState } from 'react';
import { useScene } from '../core/model/store';
import { useStats } from '../core/place/stats';
import { useBuildMetrics } from './BuildMetrics';

const W = 280, H = 150, PAD_L = 34, PAD_B = 18, PAD_T = 6, PAD_R = 6;

/**
 * Part cross-section per height, build direction up (Z on the vertical axis, like the build).
 * One series, so no legend; hover reads out the height and area.
 */
function CrossSectionChart() {
  const cs = useStats((s) => s.crossSection);
  const build = useScene((s) => s.build);
  const [hover, setHover] = useState<number | undefined>();
  const fresh = cs && cs.build === build ? cs : undefined;
  const geom = useMemo(() => {
    if (!fresh || !fresh.areas.length) return undefined;
    const { areas, step } = fresh;
    const top = areas.length * step;
    const peak = Math.max(1, ...areas);
    const x = (a: number) => PAD_L + (a / peak) * (W - PAD_L - PAD_R);
    const y = (z: number) => H - PAD_B - (z / top) * (H - PAD_B - PAD_T);
    let line = '';
    areas.forEach((a, k) => { line += `${k ? 'L' : 'M'}${x(a).toFixed(1)},${y((k + 0.5) * step).toFixed(1)}`; });
    const fill = `M${x(0)},${y(0)}L${x(areas[0])},${y(0)}${line.replace(/^M/, 'L')}L${x(areas.at(-1)!)},${y(top)}L${x(0)},${y(top)}Z`;
    return { line, fill, top, peak, x, y, step, areas };
  }, [fresh]);
  if (!geom) return <p className="muted">{cs ? 'Measuring cross-sections…' : 'Cross-sections appear once parts are placed.'}</p>;
  const k = hover;
  return (
    <figure className="xsection" aria-label="Part cross-section per height">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cross-section per height, up to ${geom.top.toFixed(0)} mm; peak ${(geom.peak / 100).toFixed(0)} cm²`}
        onMouseLeave={() => setHover(undefined)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const z = (1 - ((e.clientY - r.top) / r.height * H - PAD_T) / (H - PAD_B - PAD_T)) * geom.top;
          const i = Math.floor(z / geom.step);
          setHover(i >= 0 && i < geom.areas.length ? i : undefined);
        }}>
        <line className="axis" x1={PAD_L} y1={H - PAD_B} x2={W - PAD_R} y2={H - PAD_B} />
        <line className="axis" x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={H - PAD_B} />
        <text className="tick" x={PAD_L - 4} y={H - PAD_B} textAnchor="end" dominantBaseline="middle">0</text>
        <text className="tick" x={PAD_L - 4} y={PAD_T + 4} textAnchor="end" dominantBaseline="middle">{geom.top.toFixed(0)}</text>
        <text className="tick" x={PAD_L} y={H - 4}>0</text>
        <text className="tick" x={W - PAD_R} y={H - 4} textAnchor="end">{(geom.peak / 100).toFixed(0)} cm²</text>
        <path className="area" d={geom.fill} />
        <path className="line" d={geom.line} />
        {k !== undefined && <>
          <line className="cross" x1={PAD_L} x2={W - PAD_R} y1={geom.y((k + 0.5) * geom.step)} y2={geom.y((k + 0.5) * geom.step)} />
          <circle className="dot" r={4} cx={geom.x(geom.areas[k])} cy={geom.y((k + 0.5) * geom.step)} />
        </>}
        <rect x={PAD_L} y={PAD_T} width={W - PAD_L - PAD_R} height={H - PAD_B - PAD_T} fill="transparent" />
      </svg>
      <figcaption className="muted">{k !== undefined
        ? `At ${(k * geom.step).toFixed(0)}–${((k + 1) * geom.step).toFixed(0)} mm: ${(geom.areas[k] / 100).toFixed(1)} cm² of parts`
        : 'Height (mm, up) against part area per layer. Hover to read a layer.'}</figcaption>
    </figure>
  );
}

/** Place panel: live build metrics and the cross-section profile. */
/** Place panel: the detail behind the top bar numbers (which stay up there only). The top bar metrics open it. */
export function BuildSection() {
  const metrics = useBuildMetrics().filter((m) => m.detail);
  if (!metrics.length) return null;
  return (
    <section id="build-section" tabIndex={-1} aria-label="Build detail">
      <h2>Build detail</h2>
      <dl className="metric-list">
        {metrics.map((m) => <div key={m.id}><dt>{m.label}</dt><dd>{m.value.toLocaleString(undefined, { maximumFractionDigits: m.digits ?? 0 })}{m.unit && ` ${m.unit}`}</dd></div>)}
      </dl>
      <CrossSectionChart />
    </section>
  );
}
