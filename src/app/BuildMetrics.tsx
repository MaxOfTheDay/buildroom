import { useScene, setStage } from '../core/model/store';
import { metricText } from '../core/units';
import { useSettings } from '../core/settings';
import { getTechnology } from '../tech';
import { meshes } from '../geometry/client';
import { useStats } from '../core/place/stats';
import type { BuildMetric } from '../core/model/types';

/** Live build metrics from the technology module, in the top bar. */
export function useBuildMetrics(): BuildMetric[] {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const cs = useStats((s) => s.crossSection);
  const tech = getTechnology(build.technology);
  if (!tech || !Object.keys(build.instances).length) return [];
  return tech.metrics(build, machine, { info: (id) => meshes.info(id), crossSection: cs && cs.build === build ? cs : undefined });
}

/** The headline metrics as one quiet line in the viewport corner (Place and the review stages); opens the build detail. */
export function BuildMetrics({ suffix }: { suffix?: string }) {
  const metrics = useBuildMetrics().filter((m) => !m.detail);
  useSettings((s) => s.displayUnits);
  if (!metrics.length) return suffix ? <span className="vp-dims">{suffix}</span> : null;
  return (
    <button className="vp-dims vp-metrics" aria-label="Build metrics: open the build detail" title="Volume and cross-section per height" onClick={openBuildDetail}>
      {metrics.map((m) => <span key={m.id}>{m.label} <b>{metricText(m)}</b></span>)}
      {suffix && <span>{suffix}</span>}
    </button>
  );
}

/** Goes to Place and brings its Build detail section into view (after the panel has reset its scroll). */
function openBuildDetail() {
  setStage('place');
  setTimeout(() => {
    const el = document.getElementById('build-section');
    el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el?.focus({ preventScroll: true });
  }, 50);
}
