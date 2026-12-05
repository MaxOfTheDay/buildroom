import type { StageId } from '../core/model/types';
import { STAGES } from '../core/stages/stages';
import { Icon } from '../ui/icons';
import { useIssues } from '../core/issues/store';
import { useScene } from '../core/model/store';
import { getTechnology } from '../tech';
import { useRelease } from './ValidateSection';
import { effectiveVolume } from '../machines';

export function StageRail({ stage, onStage }: { stage: StageId; onStage(s: StageId): void }) {
  const errors = useIssues((s) => s.counts.error);
  const technology = useScene((s) => s.build.technology);
  const release = useRelease();
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const volumeKnown = useScene((s) => effectiveVolume(s.machine, s.build.machineOverrides.buildVolume).known);
  // Machine is a setting (top bar picker), not a step: it shows in the rail only while the volume is unknown
  const shown = (getTechnology(technology)?.stages ?? STAGES.map((st) => st.id)).filter((id) => id !== 'machine' || !volumeKnown || stage === 'machine');
  return (
    <nav className="rail" aria-label="Workflow stages">
      {STAGES.filter((s) => shown.includes(s.id)).map((s) => (
        <button key={s.id} aria-current={s.id === stage ? 'page' : undefined} onClick={() => onStage(s.id)}>
          <Icon name={s.id} size={22} />
          {s.label}
          {s.id === 'inspect' && errors > 0 && <span className="badge" aria-label={`${errors} errors`}>{errors}</span>}
          {s.id === 'validate' && hasParts && release.ready && <span className="badge ok" aria-label="Ready to export">✓</span>}
        </button>
      ))}
    </nav>
  );
}
