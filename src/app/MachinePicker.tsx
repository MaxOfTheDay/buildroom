import { useState } from 'react';
import { useScene, run } from '../core/model/store';
import { effectiveVolume, machineName as name, machinesByVendor, volumeLabel } from '../machines';
import { NumberField } from '../ui/components/number-field';
import { Button } from '../ui/components/button';
import { IssueNote, SeverityIcon } from '../ui/components/severity';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger } from '../ui/components/select';
import type { MachineProfile } from '../core/model/types';

const known = (m: MachineProfile) => m.buildVolume.x > 0 && m.buildVolume.y > 0 && m.buildVolume.z > 0;
const profileDims = (m: MachineProfile) => (known(m) ? volumeLabel(m.buildVolume, m.buildVolumeShape) : 'volume unknown');

/** Marks a build volume that comes from a third-party listing, not a manufacturer page. */
function Unconfirmed() {
  return <span className="inline-flex items-center gap-1 text-warn"><SeverityIcon severity="warning" decorative className="size-3.5" />unconfirmed</span>;
}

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
        <span className="text-muted-foreground">{vol.known ? volumeLabel(vol.size, vol.shape) + (vol.userEntered ? ' (entered)' : '') : 'volume unknown'}</span>
        {machine.sourceStatus === 'unconfirmed' && <Unconfirmed />}
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {machinesByVendor().map((g) => (
          <SelectGroup key={g.vendor}>
            <SelectLabel>{g.vendor}</SelectLabel>
            {g.machines.map((m) => (
              <SelectItem key={m.id} value={m.id} textValue={name(m)}>
                <span>{name(m)}</span>
                <span className="text-xs text-muted-foreground">{profileDims(m)}</span>
                {m.sourceStatus === 'unconfirmed' && <span className="text-xs"><Unconfirmed /></span>}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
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
        {machinesByVendor().map((g) => (
          <div key={g.vendor} className="machine-group">
            <h3>{g.vendor}</h3>
            <div className="machine-list">
              {g.machines.map((m) => (
                <button key={m.id} className="machine-card" aria-pressed={m.id === machine.id} onClick={() => run('machine.select', { machineId: m.id })}>
                  <b>{m.model}</b>
                  <span>{known(m) ? profileDims(m) : 'Build volume not in the profile'}{m.process ? ` · ${m.process}` : ''}</span>
                  {m.sourceStatus === 'unconfirmed' && <span><Unconfirmed /> · {m.sourceLabel ?? 'third-party source'}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section>
        <h2>Build volume</h2>
        {known(machine) ? (
          <>
            <p className="muted">
              {profileDims(machine)}{machine.buildVolumeShape === 'cylinder' ? ' (cylindrical chamber)' : ''}, from{' '}
              {machine.source ? <a href={machine.source} target="_blank" rel="noreferrer">{machine.sourceLabel ?? 'source'}</a> : 'the profile'}.
            </p>
            {machine.sourceStatus === 'unconfirmed' && <IssueNote severity="warning">Not confirmed by the manufacturer: this figure comes from {machine.sourceLabel ?? 'a third-party source'}. Check it against your machine before you rely on it.</IssueNote>}
            {machine.note && <IssueNote severity="info">{machine.note}</IssueNote>}
          </>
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
