import { useEffect, useState } from 'react';
import { Check, History, Redo2, Search, Settings, Undo2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Hint } from '../ui/components/hint';
import { setCadQuality, useCadQuality } from '../io/import-settings';
import type { CadQuality } from '../io/formats';
import { Icon } from '../ui/icons';
import { useScene, undo, redo, setStage, goToHistory, run } from '../core/model/store';
import { MachineButton } from './MachinePicker';
import { openPalette } from './CommandPalette';
import { useTheme } from '../ui/theme';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { SeverityCount } from '../ui/components/severity';
import { useRelease } from './ValidateSection';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = mac ? '⌘' : 'Ctrl+';

/** Icon button with a tooltip that also works while the button is disabled (the span takes the hover). */
function IconAction({ label, tip, keys, disabled, onClick, children }: { label: string; tip: string; keys?: string; disabled?: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={disabled ? 0 : -1} className="inline-flex rounded-md">
          <Button variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}{keys && <Kbd>{keys}</Kbd>}</TooltipContent>
    </Tooltip>
  );
}

export function TopBar() {
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const labels = useScene((s) => s.historyLabels);
  const lastDone = [...labels].reverse().find((l) => !l.undone)?.label;
  const nextRedo = labels.find((l) => l.undone)?.label;
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const buildName = useScene((s) => s.build.name);
  const release = useRelease();
  return (
    <header className="topbar">
      <h1 className="sr-only">Buildroom: {buildName}</h1>
      <div className="brand" title="Buildroom"><Icon name="logo" size={22} color="var(--accent-text)" /></div>
      <BuildName />
      <span className="divider" aria-hidden="true" />
      <MachineButton />
      <div className="spacer" />
      {/* what you can do: history, then search, settings and the build's end goal */}
      <IconAction label="Undo" tip={lastDone ? `Undo ${lastDone}` : 'Nothing to undo'} keys={canUndo ? `${MOD}Z` : undefined} disabled={!canUndo} onClick={undo}><Undo2 /></IconAction>
      <IconAction label="Redo" tip={nextRedo ? `Redo ${nextRedo}` : 'Nothing to redo'} keys={canRedo ? `${MOD}Shift+Z` : undefined} disabled={!canRedo} onClick={redo}><Redo2 /></IconAction>
      <HistoryMenu />
      <span className="divider" aria-hidden="true" />
      <IconAction label="Search commands" tip="Search commands and parts" keys={`${MOD}K`} onClick={openPalette}><Search /></IconAction>
      <SettingsMenu />
      {/* the build's end goal: primary once pre-flight is green, otherwise it carries what blocks release */}
      <Button variant={hasParts && release.ready ? 'default' : 'outline'} disabled={!hasParts} onClick={() => setStage('export')}
        aria-label={hasParts && !release.ready && release.errors ? `Export, ${release.errors} ${release.errors === 1 ? 'error blocks' : 'errors block'} release` : 'Export'}>
        Export{hasParts && !release.ready && release.errors > 0 && <SeverityCount severity="error" count={release.errors} />}
      </Button>
    </header>
  );
}

/**
 * History lives behind the undo buttons, not in every panel: newest first, steps that were undone are struck
 * through, and choosing a step undoes or redoes to just after it.
 */
function HistoryMenu() {
  const labels = useScene((s) => s.historyLabels);
  const done = labels.filter((l) => !l.undone).length;
  const list = labels.map((l, i) => ({ ...l, i })).reverse().slice(0, 40);
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={labels.length ? -1 : 0} className="inline-flex rounded-md">
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="History" disabled={!labels.length}><History /></Button>
            </PopoverTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent>{labels.length ? 'History: go back to a step' : 'No history yet'}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-64 p-1.5">
        <ol className="history-menu" aria-label="History, newest first">
          {list.map((l) => (
            <li key={l.i}>
              <button className={`${l.undone ? 'undone' : ''} ${l.i === done - 1 ? 'current' : ''}`} aria-current={l.i === done - 1 ? 'step' : undefined}
                onClick={() => goToHistory(l.i + 1)}>{l.label}</button>
            </li>
          ))}
          <li>
            <button className={done === 0 ? 'current' : ''} aria-current={done === 0 ? 'step' : undefined} onClick={() => goToHistory(0)}>Start of the build</button>
          </li>
        </ol>
      </PopoverContent>
    </Popover>
  );
}

/** The build's name, edited in place: Enter or leaving the field renames (one undo step), Escape reverts. */
function BuildName() {
  const name = useScene((s) => s.build.name);
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  const commit = () => { if (value.trim() && value.trim() !== name) void run('build.rename', { name: value }); else setValue(name); };
  return (
    <div className="buildname">
      <input id="build-name" aria-label="Build name" value={value} maxLength={80} spellCheck={false} size={Math.max(8, value.length)}
        onChange={(e) => setValue(e.target.value)} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setValue(name); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
        }} />
      <Tooltip>
        <TooltipTrigger asChild><span className="unsaved" tabIndex={0} aria-label="Not saved" /></TooltipTrigger>
        <TooltipContent>Not saved: builds are not kept yet, so a reload starts a new one</TooltipContent>
      </Tooltip>
    </div>
  );
}

const CAD_QUALITIES: { id: CadQuality; label: string }[] = [{ id: 'coarse', label: 'Coarse' }, { id: 'normal', label: 'Normal' }, { id: 'fine', label: 'Fine' }];

/** Settings that are not part of the build: theme (also in the palette) and CAD import quality. */
function SettingsMenu() {
  const [theme, setTheme] = useTheme();
  const cadQuality = useCadQuality();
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
      <PopoverContent align="end" className="w-52 p-1.5">
        <div className="menu" role="group" aria-label="Theme">
          <div className="menu-label">Theme</div>
          {(['dark', 'light'] as const).map((t) => (
            <button key={t} role="menuitemradio" aria-checked={theme === t} onClick={() => setTheme(t)}>
              <Check className={theme === t ? '' : 'invisible'} />{t === 'dark' ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
        <div className="menu" role="group" aria-label="CAD import quality">
          <div className="menu-label flex items-center gap-1">CAD import quality<Hint>How finely STEP, IGES and BREP surfaces are turned into triangles when added. Fine follows curves closely but makes bigger meshes. Applies to files added after the change.</Hint></div>
          {CAD_QUALITIES.map((q) => (
            <button key={q.id} role="menuitemradio" aria-checked={cadQuality === q.id} onClick={() => setCadQuality(q.id)}>
              <Check className={cadQuality === q.id ? '' : 'invisible'} />{q.label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
