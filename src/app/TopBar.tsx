import { useState } from 'react';
import { ChevronDown, FileCheck, FileClock, FilePlus, FolderOpen, HardDrive, History, MonitorCheck, Redo2, Save, SaveAll, Search, TriangleAlert, Undo2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Icon } from '../ui/icons';
import { startBuildRename, stopRename, useRename } from './drawer';
import { EditableName } from '../ui/components/editable-name';
import { historyStep } from './tool-preview';
import { useScene, setStage, goToHistory, run } from '../core/model/store';
import { MachineButton } from './MachinePicker';
import { SettingsMenu } from './SettingsMenu';
import { UpdateNotice } from './UpdateNotice';
import { openPalette } from './CommandPalette';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { useRelease } from './ValidateSection';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useAutosave } from './autosave';
import { storageNote, useStorage } from './storage';
import { pickProject, saveBuild, useFileState } from './project';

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
  const preview = useScene((s) => !!s.preview);
  const canRedo = useScene((s) => s.canRedo);
  const labels = useScene((s) => s.historyLabels);
  const lastDone = [...labels].reverse().find((l) => !l.undone)?.label;
  const opened = useScene((s) => !!s.opened);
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
      <IconAction label="Undo" tip={preview ? 'Cancel the preview' : lastDone ? `Undo ${lastDone}` : opened ? 'Nothing to undo since the build was opened' : 'Nothing to undo'} keys={canUndo ? `${MOD}Z` : undefined} disabled={!canUndo && !preview} onClick={() => historyStep('undo')}><Undo2 /></IconAction>
      <IconAction label="Redo" tip={preview ? 'Cancel the preview' : nextRedo ? `Redo ${nextRedo}` : 'Nothing to redo'} keys={canRedo ? `${MOD}Shift+Z` : undefined} disabled={!canRedo && !preview} onClick={() => historyStep('redo')}><Redo2 /></IconAction>
      <HistoryMenu />
      <span className="divider" aria-hidden="true" />
      <UpdateNotice />
      <IconAction label="Search commands" tip="Search commands and parts" keys={`${MOD}K`} onClick={openPalette}><Search /></IconAction>
      <SettingsMenu />
      {/* the build's end goal: primary once pre-flight is green, otherwise it carries what blocks release */}
      <Button variant="outline" disabled={!hasParts} onClick={() => setStage('export')}
        aria-label={hasParts && !release.ready && release.errors ? `Export, ${release.errors} ${release.errors === 1 ? 'error blocks' : 'errors block'} release` : 'Export'}>
        Export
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
  const opened = useScene((s) => !!s.opened);
  const done = labels.filter((l) => !l.undone).length;
  const list = labels.map((l, i) => ({ ...l, i })).reverse().slice(0, 40);
  const current = String(done);
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={labels.length ? -1 : 0} className="inline-flex rounded-md">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="History" disabled={!labels.length}><History /></Button>
            </DropdownMenuTrigger>
          </span>
        </TooltipTrigger>
        <TooltipContent>{labels.length ? 'History: go back to a step' : opened ? 'History starts when the build was opened' : 'No history yet'}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="history-menu w-64" aria-label="History, newest first">
        {/* Each entry is the state just after that step; the current one is checked, undone steps are struck through. */}
        <DropdownMenuRadioGroup value={current} onValueChange={(v) => goToHistory(Number(v))}>
          {list.map((l) => (
            <DropdownMenuRadioItem key={l.i} value={String(l.i + 1)} className={l.undone ? 'undone' : undefined}>{l.label}</DropdownMenuRadioItem>
          ))}
          <DropdownMenuRadioItem value="0">{opened ? 'Build as opened' : 'Start of the build'}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The build's name (EditableName): a click, double-click or F2 edits it; Enter or leaving renames (one undo step), Esc reverts. */
function BuildName() {
  const name = useScene((s) => s.build.name);
  const editing = useRename().where === 'build';
  return (
    <div className="buildname">
      <EditableName value={name} label="Build name" editOnClick maxLength={80} editing={editing} onEditingChange={(on) => (on ? startBuildRename() : stopRename())}
        onRename={(next) => void run('build.rename', { name: next })} />
      <BuildMenu />
    </div>
  );
}

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Where the build is kept, in words: this browser (autosave) and a file (Save). */
export function useSaveState() {
  const build = useScene((s) => s.build);
  const auto = useAutosave((s) => s);
  const file = useFileState((s) => s);
  const browser = auto.status === 'saved' ? `Kept in this browser${auto.savedAt ? ` at ${time(auto.savedAt)}` : ''}`
    : auto.status === 'saving' ? 'Keeping in this browser…'
    : auto.status === 'starting' ? 'Restoring the last build…'
    : auto.status === 'off' ? 'Not kept in this browser (autosave off)'
    : auto.message ?? 'Autosave failed';
  const inFile = !file.build ? 'Not saved to a file yet'
    : file.build === build ? `Saved to ${file.name}`
    : `Changed since ${file.name}${file.at ? ` (${time(file.at)})` : ''}`;
  const storage = storageNote(useStorage((s) => s));
  // An empty build has nothing for autosave to lose, so autosave states don't warn then (first-run review round 2);
  // a nearly full storage still does, since the next build would not fit
  const empty = Object.keys(build.parts).length === 0;
  const problem = (!empty && (auto.status === 'error' || auto.status === 'other-tab' || auto.status === 'off')) || !!storage?.warn;
  return { browser: storage?.warn && auto.status === 'saved' ? storage.text : browser, storage, inFile, problem, fileCurrent: !!file.build && file.build === build };
}

/**
 * The build's file menu, next to its name: New, Open, Save, Save as, and where the build is kept.
 * A warning dot shows only when the browser is not keeping the build (autosave failed or is in another window)
 * or its storage is nearly full; from 80% full the menu says how full.
 */
function BuildMenu() {
  const { browser, storage, inFile, problem, fileCurrent } = useSaveState();
  const [open, setOpen] = useState(false);
  const act = (f: () => unknown) => () => { setOpen(false); void f(); };
  const canNew = useScene((s) => Object.keys(s.build.parts).length > 0);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Build file menu. ${browser}. ${inFile}.`} className="buildmenu-trigger">
              {problem ? <span className="unsaved" aria-hidden="true" /> : <ChevronDown />}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{problem ? browser : 'New, open, save'}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="w-72" aria-label="Build file">
        <DropdownMenuItem onSelect={act(() => run('build.new'))} disabled={!canNew}><FilePlus />New build</DropdownMenuItem>
        <DropdownMenuItem onSelect={act(pickProject)}><FolderOpen />Open build…</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={act(() => saveBuild())}><Save />Save<DropdownMenuShortcut>{MOD}S</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuItem onSelect={act(() => saveBuild({ as: true }))}><SaveAll />Save as…</DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="save-state" role="status">
          <p className={problem ? 'warn' : ''}>{problem ? <TriangleAlert /> : <MonitorCheck />}{browser}</p>
          {storage && !storage.warn && <p><HardDrive />{storage.text}</p>}
          <p>{fileCurrent ? <FileCheck /> : <FileClock />}{inFile}</p>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
