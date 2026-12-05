import { useState } from 'react';
import { useScene, run } from '../core/model/store';
import { MACHINES, effectiveVolume } from '../machines';
import { NumberField } from '../ui/components/number-field';
import { Button } from '../ui/components/button';
import { IssueNote } from '../ui/components/severity';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/components/select';
import type { MachineProfile } from '../core/model/types';

const name = (m: MachineProfile) => (m.vendor === 'Generic' ? `Generic ${m.model}` : `${m.vendor} ${m.model}`);
const dims = (v: { x: number; y: number; z: number }) => `${v.x} × ${v.y} × ${v.z} mm`;

export function useVolume() {
  const machine = useScene((s) => s.machine);
  const override = useScene((s) => s.build.machineOverrides.buildVolume);
  return { machine, vol: effectiveVolume(machine, override) };
}

/** Compact picker for the top bar: machine name and effective build volume. */
export function MachineButton() {
  const { machine, vol } = useVolume();
  return (
    <Select value={machine.id} onValueChange={(id) => run('machine.select', { machineId: id })}>
      <SelectTrigger aria-label="Machine" className="h-9 gap-2 bg-card">
        <b className="font-semibold">{name(machine)}</b>
        <span className="text-muted-foreground">{vol.known ? dims(vol.size) + (vol.userEntered ? ' (entered)' : '') : 'volume unknown'}</span>
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {MACHINES.map((m) => <SelectItem key={m.id} value={m.id}>{name(m)}</SelectItem>)}
      </SelectContent>
    </Select>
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
            <IssueNote severity="warning">This profile has no verified build volume yet. Enter the size from your machine's datasheet to place parts against it. It is stored with this build only.</IssueNote>
            <VolumeFields size={size} onSet={set} />
            {vol.userEntered && <Button variant="outline" size="sm" className="self-start" onClick={() => run('machine.setBuildVolume', undefined)}>Clear entered volume</Button>}
          </>
        )}
      </section>
    </>
  );
}

function VolumeFields({ size, onSet }: { size: { x: number; y: number; z: number }; onSet(k: 'x' | 'y' | 'z', v: number): void }) {
  return (
    <>
      <div className="xyz" aria-hidden="true"><span /><span>X</span><span>Y</span><span>Z</span></div>
      <div className="xyz">
        <span>Size</span>
        {(['x', 'y', 'z'] as const).map((k) => (
          <NumberField key={k} label={`Build volume ${k.toUpperCase()}`} unit="mm" value={size[k]} digits={1} min={0} onCommit={(v) => onSet(k, v)} />
        ))}
      </div>
    </>
  );
}
