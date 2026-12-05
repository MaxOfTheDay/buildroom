import type { StageId } from '../core/model/types';
import { useScene, run } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { ImportSection } from './ImportSection';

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
      {stage === 'machine' ? <MachinePanel /> : <>
        {stage === 'import' && <ImportSection />}
        <PartsSection empty={EMPTY[stage]} />
      </>}
      <HistorySection />
    </aside>
  );
}

function PartsSection({ empty }: { empty: string }) {
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const list = Object.values(parts);
  const count = (pid: string) => Object.values(instances).filter((i) => i.partId === pid).length;
  return (
    <section>
      <h2>Parts</h2>
      {list.length === 0 ? <p className="empty">{empty}</p> : (
        <ul className="partlist">{list.map((p) => <li key={p.id}><span>{p.name}</span><span className="q">×{count(p.id)}</span></li>)}</ul>
      )}
      {import.meta.env.DEV && <div className="toolrow"><button className="btn" onClick={() => run('debug.addTestBox')}>Add test box</button></div>}
    </section>
  );
}

function HistorySection() {
  const labels = useScene((s) => s.historyLabels);
  if (!labels.length) return null;
  return (
    <section>
      <h2>History</h2>
      <ol className="history">{labels.slice(-12).map((h, i) => <li key={i} className={h.undone ? 'undone' : ''}>{h.label}</li>)}</ol>
    </section>
  );
}
