/**
 * Command palette (Ctrl/Cmd+K, CLAUDE.md §8): every registered command, plus stages, view modes,
 * viewport tools, machines, samples and settings. Commands with parameters open their panel,
 * commands with a preview open the preview (preview before commit), the rest run. Only commands
 * available now are listed (selection commands appear once something is selected), current stage first. A command
 * that opens something first (a preview, a panel) ends in "…", like a menu item. "?" opens it on the keyboard
 * shortcuts: every key the app binds, one row per action.
 */
import { changeMachine } from './machine-change';
import { startBuildRename } from './drawer';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { paletteStore, setPaletteOpen } from './palette-store';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '../ui/components/command';
import { invokeFromPalette, paletteCommands, type PaletteMode } from '../core/commands/palette';
import { redo, scene, select, setStage, undo, useScene } from '../core/model/store';
import { STAGES } from '../core/stages/stages';
import { getTechnology } from '../tech';
import { issuesStore, setDraw, setColour, useIssues } from '../core/issues/store';
import { DRAW_STYLES, COLOUR_SOURCES } from '../viewport/view-modes';
import { useRelease } from './ValidateSection';
import { MACHINES, machineName, volumeLabel } from '../machines';
import { useTheme } from '../ui/theme';
import { FORMATS } from '../io/formats';
import { formatShortcut, paletteFilter } from './palette-format';
import { IS_MAC } from '../ui/shortcut';
import { actionContext, actionsIn, actionState, allActions, runAction, useActionContext, type Action, type ActionContext } from './actions';

export { openPalette } from './palette-store';
const setOpen = setPaletteOpen;

/** A command that opens a preview or a panel before it acts reads like a menu item that opens something. */
const paletteLabel = (label: string, mode: PaletteMode) => (mode === 'run' || label.endsWith('…') ? label : `${label}…`);

export function CommandPalette() {
  const open = useStore(paletteStore, (s) => s.open);
  const keysOnly = useStore(paletteStore, (s) => s.keys);
  const [search, setSearch] = useState('');
  const technology = useScene((s) => s.build.technology);
  const machineId = useScene((s) => s.build.machineId);
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const hasSelection = useScene((s) => s.selection.length > 0);
  const canUndo = useScene((s) => s.canUndo);
  const canRedo = useScene((s) => s.canRedo);
  const draw = useIssues((s) => s.draw);
  const colour = useIssues((s) => s.colour);
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const st = paletteStore.getState();
        if (st.open && st.keys) paletteStore.setState({ keys: false }); else setOpen(!st.open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (!open) setSearch(''); }, [open]);

  // recomputed on open so availability follows the current build and selection
  // Repair is available whenever there are parts (it is also the fix for issues), but in the palette it only
  // shows while some part has something to repair
  const commands = useMemo(() => {
    if (!open) return [];
    const repairable = issuesStore.getState().issues.some((i) => i.fixCommandId === 'parts.repair');
    // a command an action wraps is listed as that action while the action applies (e.g. Remove for the selection)
    const c = actionContext();
    const shadowed = new Set(allActions().filter((a) => a.commandId && actionState(a.id, c).visible).map((a) => a.commandId!));
    return paletteCommands(undefined, scene.getState().stage).filter((x) => x.available && !shadowed.has(x.id) && (x.id !== 'parts.repair' || repairable));
  }, [open]);
  const release = useRelease();
  const ctx = useActionContext();
  const stages = getTechnology(technology)?.stages ?? STAGES.map((s) => s.id);

  const choose = (action: () => unknown) => () => { setOpen(false); void action(); };
  const other = theme === 'dark' ? 'light' : 'dark';

  if (keysOnly) return <ShortcutList open={open} stages={stages} choose={choose} c={ctx} />;
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Command palette" description="Search commands, stages, views and machines" filter={paletteFilter}>
      <CommandInput placeholder="Type a command or search…" value={search} onValueChange={setSearch} />
      <CommandList>
        <CommandEmpty>Nothing matches. Try a stage, a command or a machine name.</CommandEmpty>
        <CommandGroup heading="Commands">
          {commands.map((c) => (
            <CommandItem key={c.id} value={c.label} keywords={[c.id]} onSelect={choose(() => invokeFromPalette(c.id))}>
              {paletteLabel(c.label, c.mode)}
              {c.shortcut && <CommandShortcut>{formatShortcut(c.shortcut)}</CommandShortcut>}
            </CommandItem>
          ))}
          {hasParts && (
            <CommandItem value="Export build" keywords={['download', '3mf', 'job summary', 'files']} onSelect={choose(() => setStage('export'))}>
              Export build…{(release.ready || release.errors > 0) && <CommandShortcut>{release.ready ? 'Ready' : `${release.errors} ${release.errors === 1 ? 'error blocks' : 'errors block'}`}</CommandShortcut>}
            </CommandItem>
          )}
          <CommandItem value="Rename build" keywords={['name', 'title']} onSelect={choose(() => setTimeout(startBuildRename, 50))}>Rename build</CommandItem>
          {canUndo && <CommandItem value="Undo" onSelect={choose(undo)}>Undo<CommandShortcut>{formatShortcut('Mod+Z')}</CommandShortcut></CommandItem>}
          {canRedo && <CommandItem value="Redo" onSelect={choose(redo)}>Redo<CommandShortcut>{formatShortcut('Mod+Shift+Z')}</CommandShortcut></CommandItem>}
        </CommandGroup>
        {hasParts && (
          <CommandGroup heading="Selection and tools">
            <CommandItem value="Select all" onSelect={choose(() => select(Object.keys(scene.getState().build.instances)))}>Select all<CommandShortcut>{formatShortcut('Mod+A')}</CommandShortcut></CommandItem>
            {hasSelection && <CommandItem value="Clear selection" onSelect={choose(() => select([]))}>Clear selection<CommandShortcut>Esc</CommandShortcut></CommandItem>}
            {(['view', 'mode', 'tool', 'part'] as const).flatMap((g) => actionsIn(g)).map((a) => <ActionItem key={a.id} action={a} c={ctx} choose={choose} />)}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to stage">
          {STAGES.filter((s) => stages.includes(s.id)).map((s) => (
            <CommandItem key={s.id} value={`Go to ${s.label}`} keywords={['stage']} onSelect={choose(() => setStage(s.id))}>Go to {s.label}</CommandItem>
          ))}
        </CommandGroup>
        {hasParts && (
          <CommandGroup heading="View">
            {DRAW_STYLES.filter((d) => d.id !== draw).map((d) => (
              <CommandItem key={d.id} value={`Display ${d.label}`} keywords={['view', 'draw', d.id === 'xray' ? 'transparent see-through' : d.id === 'solid' ? 'shaded' : '']} onSelect={choose(() => setDraw(d.id))}>Display {d.label.toLowerCase()}</CommandItem>
            ))}
            {COLOUR_SOURCES.filter((c) => c.id !== colour).map((c) => (
              <CommandItem key={c.id} value={`Colour by ${c.label}`} keywords={['view', 'color', 'colour', c.id === 'thickness' ? 'heatmap' : '']} onSelect={choose(() => setColour(c.id))}>Colour by {c.label.toLowerCase()}</CommandItem>
            ))}
          </CommandGroup>
        )}
        {/* 100 machines would bury everything else: they show once the user types */}
        {search.trim() !== '' && (
          <CommandGroup heading="Machine">
            {MACHINES.filter((m) => m.id !== machineId && !!getTechnology(m.technology)).map((m) => (
              <CommandItem key={m.id} value={`Use ${machineName(m)}`} keywords={['machine', m.vendor, m.model]}
                onSelect={choose(() => changeMachine(m.id))}>
                Use {machineName(m)}
                <CommandShortcut>{m.buildVolume.x > 0 ? volumeLabel(m.buildVolume, m.buildVolumeShape) : 'Volume unknown'}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Build file">
          {actionsIn('file').filter((a) => a.id !== 'build.export').map((a) => <ActionItem key={a.id} action={a} c={ctx} choose={choose} />)}
        </CommandGroup>
        <CommandGroup heading="Add">
          {actionsIn('add').map((a) => <ActionItem key={a.id} action={a} c={ctx} choose={choose}
            keywords={a.id === 'files.add' ? FORMATS.flatMap((f) => [f.label.toLowerCase(), ...f.extensions]) : undefined} />)}
        </CommandGroup>
        <CommandGroup heading="Settings">
          <CommandItem value={`Switch to ${other} theme`} keywords={['theme', 'dark', 'light']} onSelect={choose(() => setTheme(other))}>Switch to {other} theme</CommandItem>
          {actionsIn('app').map((a) => <ActionItem key={a.id} action={a} c={ctx} choose={choose} />)}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

/** A registry action in the palette: listed only when it applies now, with its key. */
function ActionItem({ action, c, choose, keywords = [] }: { action: Action; c: ActionContext; choose(f: () => unknown): () => void; keywords?: string[] }) {
  const st = actionState(action.id, c);
  if (!st.ok) return null;
  return (
    <CommandItem value={st.detail ? `${st.label} ${st.detail}` : st.label} keywords={[...(action.keywords ?? []), ...keywords, action.id]} onSelect={choose(() => runAction(action.id, c))}>
      {st.detail ? `${st.label} ${st.detail}` : st.label}{action.keys && <CommandShortcut>{formatShortcut(action.keys)}</CommandShortcut>}
    </CommandItem>
  );
}

/** One row per key the app binds: actions, commands without an action, and the keys that have no button. */
function ShortcutList({ open, stages, choose, c }: { open: boolean; stages: string[]; choose(f: () => unknown): () => void; c: ActionContext }) {
  const rows = useMemo(() => {
    if (!open) return [];
    const out: { label: string; keys: string; run?: () => unknown; keywords?: string[] }[] = [];
    const seen = new Set<string>();
    const add = (r: (typeof out)[number]) => { const k = `${r.label}|${r.keys}`; if (!seen.has(k)) { seen.add(k); out.push(r); } };
    const wrapped = new Set(allActions().map((a) => a.commandId).filter(Boolean));
    for (const a of allActions()) {
      if (!a.keys || a.id === 'app.shortcuts') continue;
      const st = actionState(a.id, c);
      add({ label: st.label, keys: a.keys, run: st.ok ? () => runAction(a.id, c) : undefined, keywords: a.keywords });
    }
    for (const x of paletteCommands(undefined, scene.getState().stage)) if (x.shortcut && !wrapped.has(x.id)) add({ label: x.label, keys: x.shortcut, run: x.available ? () => invokeFromPalette(x.id) : undefined });
    add({ label: 'Undo', keys: 'Mod+Z', run: undo });
    add({ label: 'Redo', keys: 'Mod+Shift+Z', run: redo });
    add({ label: 'Select all', keys: 'Mod+A', run: () => select(Object.keys(scene.getState().build.instances)) });
    add({ label: 'Cancel, or step the selection up', keys: 'Esc' });
    add({ label: 'Apply the preview', keys: 'Enter' });
    add({ label: 'Search commands', keys: 'Mod+K', run: () => setTimeout(() => paletteStore.setState({ open: true, keys: false }), 0) });
    STAGES.filter((st) => stages.includes(st.id)).forEach((st, i) => add({ label: `Go to ${st.label}`, keys: `Alt+${i + 1}`, run: () => setStage(st.id) }));
    return out.sort((a, b) => a.label.localeCompare(b.label));
  }, [open, stages, c]);
  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Keyboard shortcuts" description="Every key Buildroom binds" filter={paletteFilter}>
      <CommandInput placeholder="Search shortcuts…" />
      <CommandList>
        <CommandEmpty>No shortcut matches.</CommandEmpty>
        <CommandGroup heading="Keyboard shortcuts">
          {rows.map((r) => (
            <CommandItem key={`${r.label}|${r.keys}`} value={`${r.label} ${r.keys}`} keywords={r.keywords} onSelect={choose(() => r.run?.())}>
              {r.label}<CommandShortcut>{formatShortcut(r.keys)}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="While dragging">
          <CommandItem value="Snap coarse Ctrl drag" onSelect={choose(() => undefined)}>Snap to 10 mm or 15°<CommandShortcut>{IS_MAC ? '⌘' : 'Ctrl'}</CommandShortcut></CommandItem>
          <CommandItem value="Snap fine Shift drag" onSelect={choose(() => undefined)}>Snap to 1 mm or 1°<CommandShortcut>Shift</CommandShortcut></CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
