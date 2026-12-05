import type { StageId } from '../core/model/types';
import { useScene, run, select } from '../core/model/store';
import { MachinePanel } from './MachinePicker';
import { ImportSection } from './ImportSection';
import { InspectSection } from './InspectSection';
import { TransformSection } from './TransformSection';
import { BenchSection, benchMode } from './BenchSection';
import { NumberField } from '../ui/NumberField';

const EMPTY: Record<StageId, string> = {
  machine: 'Pick the machine you are preparing this build for.',
  import: 'Drop STL or 3MF files on the viewport to add parts.',
  inspect: 'Select a part to see its size and mesh checks.',
  support: 'Supports are not needed for this technology.',
  place: 'Import parts first, then set how many copies of each you need.',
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
        <PartsSection empty={EMPTY[stage]} stage={stage} />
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
      <div className="toolrow"><button className="btn" onClick={() => run('instances.arrange')}>{n ? `Arrange ${n} selected` : 'Arrange all on plate'}</button></div>
    </section>
  );
}

function PartsSection({ empty, stage }: { empty: string; stage: StageId }) {
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  const list = Object.values(parts);
  const copies = (pid: string) => Object.values(instances).filter((i) => i.partId === pid);
  const editable = stage === 'place';
  const selLocked = selection.length > 0 && selection.every((id) => instances[id]?.locked);
  return (
    <section>
      <h2>Parts</h2>
      {list.length === 0 ? <p className="empty">{empty}</p> : (
        <ul className="partlist">{list.map((p) => {
          const own = copies(p.id);
          const locked = own.filter((i) => i.locked).length;
          const picked = own.length > 0 && own.every((i) => selection.includes(i.id));
          return (
            <li key={p.id} className={picked ? 'picked' : ''}>
              <button className="name" title={p.name} onClick={() => select(own.map((i) => i.id))}>{p.name}</button>
              {locked > 0 && <span className="q" title={`${locked} locked`}>{locked} locked</span>}
              {editable ? (
                <span className="qty">
                  <button className="btn small" aria-label={`Fewer ${p.name}`} disabled={own.length <= 1} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length - 1 })}>−</button>
                  <NumberField label={`Quantity of ${p.name}`} value={own.length} digits={0} min={1} onCommit={(v) => run('parts.setQuantity', { partId: p.id, quantity: Math.round(v) })} />
                  <button className="btn small" aria-label={`More ${p.name}`} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length + 1 })}>+</button>
                </span>
              ) : <span className="q">×{own.length}</span>}
            </li>
          );
        })}</ul>
      )}
      {editable && selection.length > 0 && (
        <div className="toolrow"><button className="btn" onClick={() => run('instances.setLocked', { ids: selection, locked: !selLocked })}>{selLocked ? 'Unlock selected' : 'Lock selected'} (L)</button></div>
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
