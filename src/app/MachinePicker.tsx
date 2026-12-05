import { useState } from 'react';
import { useScene, run } from '../core/model/store';
import { MACHINES, effectiveVolume } from '../machines';
import { Icon } from '../ui/icons';
import { NumberField } from '../ui/NumberField';
import type { MachineProfile } from '../core/model/types';

const name = (m: MachineProfile) => (m.vendor === 'Generic' ? `Generic ${m.model}` : `${m.vendor} ${m.model}`);
const dims = (v: { x: number; y: number; z: number }) => `${v.x} × ${v.y} × ${v.z} mm`;

export function useVolume() {
  const machine = useScene((s) => s.machine);
  const override = useScene((s) => s.build.machineOverrides.buildVolume);
  return { machine, vol: effectiveVolume(machine, override) };
}

/** Compact picker for the top bar: a button with a native select over it. */
export function MachineButton() {
  const { machine, vol } = useVolume();
  return (
    <label className="btn machine-btn">
      <b>{name(machine)}</b>
      <span className="dims">{vol.known ? dims(vol.size) + (vol.userEntered ? ' (entered)' : '') : 'volume unknown'}</span>
      <Icon name="chevron" size={14} color="var(--muted)" />
      <select aria-label="Machine" value={machine.id} onChange={(e) => run('machine.select', { machineId: e.target.value })}>
        {MACHINES.map((m) => <option key={m.id} value={m.id}>{name(m)}</option>)}
      </select>
    </label>
  );
}

/** Machine stage panel: profile cards plus a build-volume entry when the profile leaves it unknown. */
export function MachinePanel() {
  const { machine, vol } = useVolume();
  // Draft until all three are entered; then each edit is one undoable command.
  const [draft, setDraft] = useState({ x: 0, y: 0, z: 0 });
  const size = vol.known ? vol.size : draft;
  const set = (k: 'x' | 'y' | 'z', v: number) => {
    const next = { ...size, [k]: v };
    if (next.x > 0 && next.y > 0 && next.z > 0) run('machine.setBuildVolume', next);
    else setDraft(next);
  };
  return (
    <>
      <section>
        <h2>Machine</h2>
        <div className="machine-list">
          {MACHINES.map((m) => (
            <button key={m.id} className="machine-card" aria-pressed={m.id === machine.id} onClick={() => run('machine.select', { machineId: m.id })}>
              <b>{name(m)}</b>
              <span>{m.buildVolume.x > 0 ? dims(m.buildVolume) : 'Build volume not in the profile yet'} · {m.verified ? 'verified' : 'not verified'}</span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>Build volume</h2>
        {machine.buildVolume.x > 0 && machine.buildVolume.y > 0 && machine.buildVolume.z > 0 ? (
          <p className="muted">{dims(machine.buildVolume)} from the profile{machine.verified ? '' : ', not yet checked against the datasheet'}.</p>
        ) : (
          <>
            <div className="note">This profile has no verified build volume yet. Enter the size from your machine's datasheet to place parts against it. It is stored with this build only.</div>
            <VolumeFields size={size} onSet={set} />
            {vol.userEntered && <button className="btn small" onClick={() => run('machine.setBuildVolume', undefined)}>Clear entered volume</button>}
          </>
        )}
      </section>
    </>
  );
}

function VolumeFields({ size, onSet }: { size: { x: number; y: number; z: number }; onSet(k: 'x' | 'y' | 'z', v: number): void }) {
  return (
    <div className="xyz">
      <span>mm</span>
      {(['x', 'y', 'z'] as const).map((k) => (
        <div className="field" key={k}><label>{k.toUpperCase()}</label><NumberField label={`Build volume ${k.toUpperCase()}`} value={size[k]} digits={1} min={0} onCommit={(v) => onSet(k, v)} /></div>
      ))}
    </div>
  );
}
