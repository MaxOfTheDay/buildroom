import type { StageId } from '../core/model/types';
import { useScene, run, select } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { ImportSection } from './ImportSection';
import { SamplesSection } from './SamplesSection';
import { InspectSection } from './InspectSection';
import { TransformSection } from './TransformSection';
import { BenchSection, benchMode } from './BenchSection';
import { Button } from '../ui/components/button';

const EMPTY: Record<StageId, string> = {
  machine: 'Pick the machine you are preparing this build for.',
  import: 'Drop STL or 3MF files on the viewport to add parts.',
  inspect: 'Select a part to see its size and mesh checks.',
  support: 'Supports are not needed for this technology.',
  place: 'Select a part in the viewport or the list to move, rotate or scale it.',
  validate: 'Validation checks arrive in a later milestone.',
  export: '3MF export arrives in a later milestone.',
};

export function ContextPanel({ stage }: { stage: StageId }) {
  return (
    <aside className="panel" aria-label="Context panel">
      {benchMode() && <BenchSection />}
      {stage === 'machine' ? <MachinePanel /> : <>
        {stage === 'import' && <ImportSection />}
        {stage === 'inspect' && <InspectSection />}
        <TransformSection />
        {stage === 'place' && <ArrangeSection />}
        <PartsSection empty={EMPTY[stage]} />
        {stage === 'import' && <SamplesSection />}
      </>}
      <HistorySection />
    </aside>
  );
}

function ArrangeSection() {
  const any = useScene((s) => Object.keys(s.build.instances).length > 0);
  const n = useScene((s) => s.selection.length);
  if (!any) return null;
  return (
    <section>
      <h2>Arrange</h2>
      <p className="muted">Lays parts out on the plate without overlaps, keeping their orientation. Automatic 3D packing comes in the Place milestone.</p>
      <div className="toolrow"><Button variant="outline" size="sm" onClick={() => run('instances.arrange')}>{n ? `Arrange ${n} selected` : 'Arrange all on plate'}</Button></div>
    </section>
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
        <ul className="partlist">{list.map((p) => (
          <li key={p.id}>
            <button className="rounded-sm text-left hover:text-accent-text" onClick={() => select(Object.values(instances).filter((i) => i.partId === p.id).map((i) => i.id))}>{p.name}</button>
            <span className="q">×{count(p.id)}</span>
          </li>
        ))}</ul>
      )}
      {import.meta.env.DEV && <div className="toolrow"><Button variant="outline" size="sm" onClick={() => run('debug.addTestBox')}>Add test box</Button></div>}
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
