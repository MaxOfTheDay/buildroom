import { useScene } from '../core/model/store';
import { getTechnology } from '../tech';
import { meshes } from '../geometry/client';

/** Live build metrics from the technology module, in the top bar. */
export function BuildMetrics() {
  const build = useScene((s) => s.build);
  const machine = useScene((s) => s.machine);
  const tech = getTechnology(build.technology);
  if (!tech || !Object.keys(build.instances).length) return null;
  const metrics = tech.metrics(build, machine, { info: (id) => meshes.info(id) });
  return (
    <div className="metrics" aria-label="Build metrics">
      {metrics.map((m) => <span key={m.id}>{m.label} <b>{m.value.toLocaleString(undefined, { maximumFractionDigits: m.digits ?? 0 })}{m.unit && ` ${m.unit}`}</b></span>)}
    </div>
  );
}
