import { Settings } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Button } from '../ui/components/button';
import { Hint } from '../ui/components/hint';
import { ToggleGroup, ToggleGroupItem } from '../ui/components/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useTheme } from '../ui/theme';

/** One row: label (with an optional hint) left, control right. */
function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="settings-row">
      <span className="inline-flex items-center gap-1">{label}{hint && <Hint>{hint}</Hint>}</span>
      {children}
    </div>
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

/** Settings that are not part of the build: they stay on this device (src/core/settings.ts; theme in src/ui/theme.ts). */
export function SettingsMenu() {
  const [theme, setTheme] = useTheme();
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
      <PopoverContent align="end" className="settings-menu w-80 p-3" aria-label="Settings">
        <Row label="Theme">
          <Choice label="Theme" value={theme} options={[{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }]} onChange={setTheme} />
        </Row>
      </PopoverContent>
    </Popover>
  );
}
