import { changeMachine } from './machine-change';
import { useState } from 'react';
import { useSettings } from '../core/settings';
import { LengthField, useLengthUnit } from './LengthField';
import { AxisFields } from '../ui/components/panel';
import { useScene, run } from '../core/model/store';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/components/dialog';
import { setMachineDetailsOpen, useMachineDetailsOpen } from './machine-details';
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
 * opens a dialog for the volume source and manual entry (the machine is a setting, not a stage). Choosing a machine is the
 * `machine.select` command, so it is undoable.
 */
export function MachineButton() {
  const { machine, vol } = useVolume();
  const [open, setOpen] = useState(false);
  const choose = (id: string) => { setOpen(false); if (id !== machine.id) void changeMachine(id); };
  // the list opens on the machine you have (highlighted, in view), with the generic profile last
  const itemValue = (m: MachineProfile) => `${name(m)} ${profileDims(m)} ${m.process ?? ''} ${FAMILY[m.technology] ?? ''}`.trim();
  const groups = [...machinesByVendor()].sort((a, b) => Number(a.vendor === 'Generic') - Number(b.vendor === 'Generic'));
  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (o) requestAnimationFrame(() => document.querySelector('[data-machine-current=true]')?.scrollIntoView({ block: 'center' }));
  };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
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
        <Command filter={matchAll} defaultValue={itemValue(machine)}>
          <CommandInput placeholder="Search machines, vendors or sizes" />
          <CommandList className="max-h-[360px]">
            <CommandEmpty>No machine matches.</CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={`${g.technology}:${g.vendor}`} heading={groupHeading(g)}>
                {g.machines.map((m) => (
                  <CommandItem key={m.id} value={itemValue(m)} onSelect={() => choose(m.id)} disabled={!usable(m)}
                    data-checked={m.id === machine.id} data-machine-current={m.id === machine.id} className="flex-col items-start gap-0">
                    <span className="flex w-full items-center gap-2"><span className="font-medium">{m.model}</span>{m.id === machine.id && <Check className="ml-auto size-3.5" aria-label="Current machine" />}</span>
                    <span className="text-xs text-muted-foreground">{profileDims(m)}{m.sourceStatus === 'unconfirmed' ? ' · unconfirmed' : ''}{usable(m) ? '' : ` · ${NOT_YET}`}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="border-t border-border p-1">
            <Button variant="ghost" size="sm" className="w-full justify-start px-2" onClick={() => { setOpen(false); setMachineDetailsOpen(true); }}>Machine details and build volume…</Button>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Machine details: where the build volume comes from, or its entry when the profile leaves it unknown. */
export function MachineDetailsDialog() {
  const open = useMachineDetailsOpen();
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
    <Dialog open={open} onOpenChange={setMachineDetailsOpen}>
      <DialogContent className="sm:max-w-md" aria-describedby="machine-details-desc">
        <DialogTitle className="text-base font-semibold">{name(machine)}</DialogTitle>
        <DialogDescription id="machine-details-desc" className="text-muted-foreground">
          {known(machine) ? `Build volume ${profileDims(machine)}${machine.buildVolumeShape === 'cylinder' ? ' (cylindrical chamber)' : ''}${machine.process ? ` · ${machine.process}` : ''}` : 'Build volume not in the profile'}
        </DialogDescription>
        {known(machine) ? (
          <>
            <p className="muted">From {machine.source ? <ExternalLink href={machine.source}>{machine.sourceLabel ?? 'source'}</ExternalLink> : 'the profile'}.</p>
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
      </DialogContent>
    </Dialog>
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
