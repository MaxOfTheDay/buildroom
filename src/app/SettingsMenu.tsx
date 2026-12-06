import { Settings } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Button } from '../ui/components/button';
import { Hint } from '../ui/components/hint';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useThemeChoice } from '../ui/theme';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../ui/components/select';
import { NAVIGATION, setSetting, useSettings } from '../core/settings';
import { NAV_HELP } from '../viewport/navigation';
import { setCadQuality, useCadQuality } from '../io/import-settings';
import { machineName, machinesByVendor, startMachineId } from '../machines';
import { getTechnology } from '../tech';
import { Separator } from '../ui/components/separator';
import { actionContext, actionIcon, actionsIn, labelOf } from './actions';
import { installWay, useInstall } from './install';
import { useUpdate } from './updates';
import { offerPersist, useStorage } from './storage';
import { GPU_ADVICE, gpuStore } from '../viewport/gpu-check';
import { Note } from '../ui/components/panel';

/** One row: label (with an optional hint) left, control right. */
function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="settings-row">
      <span className="inline-flex items-center gap-1 whitespace-nowrap">{label}{hint && <Hint>{hint}</Hint>}</span>
      {children}
    </div>
  );
}

/** What the browser gives the 3D view, and how to fix what holds it back (src/viewport/gpu-check.ts). */
function GraphicsRow() {
  const r = gpuStore((g) => g.report);
  if (!r) return null;
  return (
    <>
      <Row label="Graphics" hint="What the browser and system give the 3D view. Browser and system settings decide most of its speed.">
        <span className="max-w-72 text-right text-muted-foreground selectable [overflow-wrap:anywhere]">{r.summary}</span>
      </Row>
      {r.problems.map((p) => <Note key={p} className="settings-note max-w-sm"><b>{GPU_ADVICE[p].title}.</b> {GPU_ADVICE[p].fix}</Note>)}
    </>
  );
}

/** A few labelled choices as a segmented control. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { id: T; label: string }[]; onChange(v: T): void }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" aria-label={label} value={value} onValueChange={(v) => { if (v) onChange(v as T); }}>
      {options.map((o) => <ToggleGroupItem key={o.id} value={o.id}>{o.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

const UNITS = [{ id: 'mm', label: 'mm' }, { id: 'in', label: 'inch' }] as const;

const QUALITY_HELP = 'Auto stays sharp and lowers resolution only while moving if frames get slow. High always draws at full resolution and detail, for strong graphics. Battery draws fewer pixels and coarser distant parts, for weak laptops and big builds.';

/** Settings that are not part of the build: they stay on this device (src/core/settings.ts; theme in src/ui/theme.ts). */
export function SettingsMenu() {
  const [theme, setTheme] = useThemeChoice();
  const s = useSettings((a) => a);
  const cadQuality = useCadQuality();
  useInstall(installWay); useUpdate((u) => u.available); useStorage(offerPersist); // the app actions below follow these while the menu is open
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Settings"><Settings /></Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="settings-menu w-max p-3" aria-label="Settings">
        <Row label="Theme">
          <Choice label="Theme" value={theme} options={[{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'System' }]} onChange={setTheme} />
        </Row>
        <Row label="Mouse" hint={NAV_HELP[s.navigation].help}>
          <Select value={s.navigation} onValueChange={(v) => setSetting('navigation', v as typeof s.navigation)}>
            <SelectTrigger className="w-36" aria-label="Mouse navigation"><SelectValue /></SelectTrigger>
            <SelectContent>{NAVIGATION.map((n) => <SelectItem key={n} value={n}>{NAV_HELP[n].label}</SelectItem>)}</SelectContent>
          </Select>
        </Row>
        <Row label="New builds on" hint="The machine a new build starts on. Change the machine of the current build in the top bar.">
          <Select value={startMachineId(s.defaultMachineId)} onValueChange={(v) => setSetting('defaultMachineId', v)}>
            <SelectTrigger className="w-44" aria-label="Machine for new builds"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-80">
              {machinesByVendor().filter((g) => getTechnology(g.technology)).map((g) => ( // only machines a build can use now
                <SelectGroup key={`${g.technology}:${g.vendor}`}>
                  <SelectLabel>{g.vendor}</SelectLabel>
                  {g.machines.map((m) => <SelectItem key={m.id} value={m.id}>{machineName(m)}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Show lengths in">
          <Choice label="Show lengths in" value={s.displayUnits} options={UNITS} onChange={(v) => setSetting('displayUnits', v)} />
        </Row>
        <Row label="Files without units" hint="STL, OBJ and similar files carry no units. Parts from them are read in this unit and marked as assumed; Scale part can still change them.">
          <Choice label="Files without units" value={s.unitlessFiles} options={UNITS} onChange={(v) => setSetting('unitlessFiles', v)} />
        </Row>
        <Row label="CAD import quality" hint="How finely STEP, IGES and BREP surfaces are turned into triangles when added. Fine follows curves closely but makes bigger meshes. Applies to files added after the change.">
          <Choice label="CAD import quality" value={cadQuality} options={[{ id: 'coarse', label: 'Coarse' }, { id: 'normal', label: 'Normal' }, { id: 'fine', label: 'Fine' }]} onChange={setCadQuality} />
        </Row>
        <Row label="Viewport background" hint="Match theme follows the theme above (a soft light grey in Light). Dark keeps parts and colours as bright as possible; Light suits bright rooms and printouts.">
          <Choice label="Viewport background" value={s.viewportBackground} options={[{ id: 'theme', label: 'Match' }, { id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }]} onChange={(v) => setSetting('viewportBackground', v)} />
        </Row>
        <Row label="Viewport quality" hint={QUALITY_HELP}>
          <Choice label="Viewport quality" value={s.viewportQuality} options={[{ id: 'auto', label: 'Auto' }, { id: 'high', label: 'High' }, { id: 'battery', label: 'Battery' }]} onChange={(v) => setSetting('viewportQuality', v)} />
        </Row>
        <GraphicsRow />
        <Separator />
        {/* app-level actions (New version, Install, About) from the registry, quiet at the foot of the menu */}
        <div className="settings-foot">
          {actionsIn('app').filter((a) => a.visible?.(actionContext()) ?? true).map((a) => { const c = actionContext(); return (
            <Button key={a.id} variant="ghost" size="xs" className="text-muted-foreground" onClick={() => a.run(c)}>{actionIcon(a, c)}{labelOf(a, c)}</Button>
          ); })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
