import type { StageId } from '../core/model/types';

const EMPTY: Record<StageId, string> = {
  machine: 'Pick the machine you are preparing this build for.',
  import: 'Drop STL or 3MF files on the viewport to add parts.',
  inspect: 'Select a part to see its size and mesh checks.',
  place: 'Select a part to move, rotate or scale it.',
  validate: 'Validation checks arrive in a later milestone.',
  export: '3MF export arrives in a later milestone.',
};

export function ContextPanel({ stage }: { stage: StageId }) {
  return (
    <aside className="panel" aria-label="Context panel">
      <section><p className="empty">{EMPTY[stage]}</p></section>
    </aside>
  );
}
