import { useState } from 'react';
import { useSettings } from '../core/settings';
import { LengthField, useLengthUnit } from './LengthField';
import { AxisFields } from '../ui/components/panel';
import { useScene, run, setStage } from '../core/model/store';
import { Check, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../ui/components/command';
import { effectiveVolume, machineName as name, machinesByVendor, volumeLabel } from '../machines';
import { Button } from '../ui/components/button';
import { IssueNote, SeverityIcon } from '../ui/components/severity';
import { getTechnology } from '../tech';
import type { MachineProfile, TechnologyId } from '../core/model/types';
import { ExternalLink } from '../ui/components/external-link';

const known = (m: MachineProfile) => m.buildVolume.x > 0 && m.buildVolume.y > 0 && m.buildVolume.z > 0;
const profileDims = (m: MachineProfile) => (known(m) ? volumeLabel(m.buildVolume, m.buildVolumeShape) : 'volume unknown');

/** A machine can be chosen only when its technology has a workflow (metal PBF is listed but not built yet). */
const usable = (m: MachineProfile) => !!getTechnology(m.technology);
const FAMILY: Partial<Record<TechnologyId, string>> = { 'metal-pbf': 'Metal' };
const groupHeading = (g: { technology: TechnologyId; vendor: string }) => (FAMILY[g.technology] ? `${FAMILY[g.technology]} · ${g.vendor}` : g.vendor);
const NOT_YET = 'metal workflow not available yet';

/** Marks a build volume that comes from a third-party listing, not a manufacturer page. */
function Unconfirmed() {
  return <span className="inline-flex items-center gap-1 text-warn"><SeverityIcon severity="warning" decorative className="size-3.5" />unconfirmed</span>;
}

export function useVolume() {
  const machine = useScene((s) => s.machine);
  const override = useScene((s) => s.build.machineOverrides.buildVolume);
  useSettings((s) => s.displayUnits); // labels follow the display units
  return { machine, vol: effectiveVolume(machine, override) };
}

/** Every typed word must appear in the machine's name, size or process (cmdk's fuzzy default ranked "HP 5" under Farsoon). */
const matchAll = (value: string, search: string) => {
  const v = value.toLowerCase();
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((w) => v.includes(w)) ? 1 : 0;
};

/**
 * Top bar machine picker: a searchable list (vendor, model, size) instead of a long select. "Machine details"
 * opens the Machine panel for the volume source and manual entry. Choosing a machine is the
 * `machine.select` command, so it is undoable.
 */
export function MachineButton() {
  const { machine, vol } = useVolume();
  const [open, setOpen] = useState(false);
  const choose = (id: string) => { setOpen(false); if (id !== machine.id) void run('machine.select', { machineId: id }); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" aria-label={`Machine: ${name(machine)}, ${vol.known ? volumeLabel(vol.size, vol.shape) : 'volume unknown'}`}
          title={vol.known ? `Build volume ${volumeLabel(vol.size, vol.shape)}${vol.userEntered ? ' (entered)' : ''}` : 'Build volume unknown'} className="h-9 gap-2 font-normal">
          <b className="font-semibold">{name(machine)}</b>
          {!vol.known && <span className="text-warn-ink">volume unknown</span>}
          {machine.sourceStatus === 'unconfirmed' && <Unconfirmed />}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[380px] p-0">
        <Command filter={matchAll}>
          <CommandInput placeholder="Search machines, vendors or sizes" />
          <CommandList className="max-h-[360px]">
            <CommandEmpty>No machine matches.</CommandEmpty>
            {machinesByVendor().map((g) => (
              <CommandGroup key={`${g.technology}:${g.vendor}`} heading={groupHeading(g)}>
                {g.machines.map((m) => (
                  <CommandItem key={m.id} value={`${name(m)} ${profileDims(m)} ${m.process ?? ''} ${FAMILY[m.technology] ?? ''}`} onSelect={() => choose(m.id)} disabled={!usable(m)}
                    data-checked={m.id === machine.id} className="flex-col items-start gap-0">
                    <span className="flex w-full items-center gap-2"><span className="font-medium">{m.model}</span>{m.id === machine.id && <Check className="ml-auto size-3.5" aria-label="Current machine" />}</span>
                    <span className="text-xs text-muted-foreground">{profileDims(m)}{m.sourceStatus === 'unconfirmed' ? ' · unconfirmed' : ''}{usable(m) ? '' : ` · ${NOT_YET}`}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="border-t border-border p-1.5">
            <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => { setOpen(false); setStage('machine'); }}>Machine details and build volume…</Button>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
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
        <h2 id="machine-list-label">Machine</h2>
        {/* one radio group: Tab lands on the chosen machine, arrows move between machines, Space or Enter chooses */}
        <div role="radiogroup" aria-labelledby="machine-list-label" onKeyDown={(e) => {
          const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'];
          if (!keys.includes(e.key)) return;
          e.preventDefault();
          const list = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]:not(:disabled)')];
          const i = list.indexOf(document.activeElement as HTMLButtonElement);
          const next = list[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
          next?.focus(); // Space or Enter chooses: choosing is a command (history, resets an entered volume)
        }}>
        {machinesByVendor().map((g) => (
          <div key={`${g.technology}:${g.vendor}`} className="machine-group">
            <h3>{groupHeading(g)}</h3>
            <div className="machine-list">
              {g.machines.map((m) => (
                <button key={m.id} className="machine-card" role="radio" aria-checked={m.id === machine.id} data-checked={m.id === machine.id} tabIndex={m.id === machine.id ? 0 : -1}
                  disabled={!usable(m)} aria-disabled={!usable(m)} onClick={() => run('machine.select', { machineId: m.id })}>
                  <b>{m.model}</b>
                  <span>{known(m) ? profileDims(m) : 'Build volume not in the profile'}{m.process ? ` · ${m.process}` : ''}</span>
                  {m.sourceStatus === 'unconfirmed' && <span><Unconfirmed /> · {m.sourceLabel ?? 'third-party source'}</span>}
                  {!usable(m) && <span>Listed for reference: {NOT_YET}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        </div>
      </section>
      <section>
        <h2>Build volume</h2>
        {known(machine) ? (
          <>
            <p className="muted">
              {profileDims(machine)}{machine.buildVolumeShape === 'cylinder' ? ' (cylindrical chamber)' : ''}, from{' '}
              {machine.source ? <ExternalLink href={machine.source}>{machine.sourceLabel ?? 'source'}</ExternalLink> : 'the profile'}.
            </p>
            {machine.sourceStatus === 'unconfirmed' && <IssueNote severity="warning">Not confirmed by the manufacturer: this figure comes from {machine.sourceLabel ?? 'a third-party source'}. Check it against your machine before you rely on it.</IssueNote>}
            {machine.note && <IssueNote severity="info">{machine.note}</IssueNote>}
          </>
        ) : (
          <>
            <IssueNote severity="warning">No verified build volume yet. Enter it from your machine's datasheet (kept with this build only).</IssueNote>
            <VolumeFields size={size} onSet={set} />
            {vol.userEntered && <Button variant="outline" size="sm" className="self-start" onClick={() => run('machine.setBuildVolume', undefined)}>Clear entered volume</Button>}
          </>
        )}
      </section>
    </>
  );
}

function VolumeFields({ size, onSet }: { size: { x: number; y: number; z: number }; onSet(k: 'x' | 'y' | 'z', v: number): void }) {
  const unit = useLengthUnit();
  return (
    <AxisFields label="Size" unit={unit}>
      {(['x', 'y', 'z'] as const).map((k) => (
        <LengthField key={k} prefix={k.toUpperCase()} showUnit={false} label={`Build volume ${k.toUpperCase()}`} value={size[k]} digits={1} min={0} onCommit={(v) => onSet(k, v)} />
      ))}
    </AxisFields>
  );
}
