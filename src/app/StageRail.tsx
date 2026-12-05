import type { StageId } from '../core/model/types';
import { STAGES } from '../core/stages/stages';
import { Icon } from '../ui/icons';

export function StageRail({ stage, onStage }: { stage: StageId; onStage(s: StageId): void }) {
  return (
    <nav className="rail" aria-label="Workflow stages">
      {STAGES.map((s) => (
        <button key={s.id} aria-current={s.id === stage ? 'page' : undefined} onClick={() => onStage(s.id)}>
          <Icon name={s.id} size={22} />
          {s.label}
        </button>
      ))}
    </nav>
  );
}
