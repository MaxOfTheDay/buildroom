import { useScene, setStage } from '../core/model/store';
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

export function BuildMetrics() {
  const metrics = useBuildMetrics().filter((m) => !m.detail);
  if (!metrics.length) return null;
  return (
    <button className="metrics" aria-label="Build metrics: open the build detail" title="Volume and cross-section per height" onClick={openBuildDetail}>
      {metrics.map((m) => <span key={m.id}>{m.label} <b>{m.value.toLocaleString(undefined, { maximumFractionDigits: m.digits ?? 0 })}{m.unit && ` ${m.unit}`}</b></span>)}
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
