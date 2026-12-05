/**
 * Command palette (Ctrl/Cmd+K, CLAUDE.md §8): every registered command, plus stages, view modes,
 * viewport tools, machines, samples and settings. Commands with parameters open their panel,
 * commands with a preview open the preview (preview before commit), the rest run. Only commands
 * available now are listed (selection commands appear once something is selected), current stage first.
 */
import { useEffect, useMemo, useState } from 'react';
import { createStore, useStore } from 'zustand';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '../ui/components/command';
import { invokeFromPalette, paletteCommands, type PaletteMode } from '../core/commands/palette';
import { redo, scene, select, setStage, undo, useScene, run } from '../core/model/store';
import { STAGES } from '../core/stages/stages';
import { getTechnology } from '../tech';
import { issuesStore, setDraw, setColour, useIssues } from '../core/issues/store';
import { DRAW_STYLES, COLOUR_SOURCES } from '../viewport/view-modes';
import { useRelease } from './ValidateSection';
import { openTool } from './drawer';
import { MACHINES, machineName, volumeLabel } from '../machines';
import { useTheme } from '../ui/theme';
import { activeInteraction, activeViewport } from './ViewportHost';
import { addSampleBuild } from './samples';
import { openAddMenu } from './AddMenu';
import { openFiles } from './PartsColumn';
import { FORMATS } from '../io/formats';
import { pickProject, saveBuild } from './project';
import { formatShortcut, paletteFilter } from './palette-format';

const paletteStore = createStore<{ open: boolean }>()(() => ({ open: false }));
export const openPalette = () => paletteStore.setState({ open: true });
const setOpen = (open: boolean) => paletteStore.setState({ open });

const MODE_HINT: Record<PaletteMode, string> = { run: '', preview: 'Preview', panel: 'Open panel' };

export function CommandPalette() {
  const open = useStore(paletteStore, (s) => s.open);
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
        setOpen(!paletteStore.getState().open);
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
    return paletteCommands(undefined, scene.getState().stage).filter((c) => c.available && (c.id !== 'parts.repair' || repairable));
  }, [open]);
  const release = useRelease();
  const stages = getTechnology(technology)?.stages ?? STAGES.map((s) => s.id);

  const choose = (action: () => unknown) => () => { setOpen(false); void action(); };
  const other = theme === 'dark' ? 'light' : 'dark';

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Command palette" description="Search commands, stages, views and machines" filter={paletteFilter}>
      <CommandInput placeholder="Type a command or search…" value={search} onValueChange={setSearch} />
      <CommandList>
        <CommandEmpty>Nothing matches. Try a stage, a command or a machine name.</CommandEmpty>
        <CommandGroup heading="Commands">
          {commands.map((c) => (
            <CommandItem key={c.id} value={c.label} keywords={[c.id]} onSelect={choose(() => invokeFromPalette(c.id))}>
              {c.label}
              <CommandShortcut>{c.shortcut ? formatShortcut(c.shortcut) : MODE_HINT[c.mode]}</CommandShortcut>
            </CommandItem>
          ))}
          {hasParts && (
            <CommandItem value="Export build" keywords={['download', '3mf', 'job summary', 'files']} onSelect={choose(() => setStage('export'))}>
              Export build<CommandShortcut>{release.ready ? 'Ready' : release.errors ? `${release.errors} ${release.errors === 1 ? 'error blocks' : 'errors block'}` : 'Open panel'}</CommandShortcut>
            </CommandItem>
          )}
          <CommandItem value="Rename build" keywords={['name', 'title']} onSelect={choose(() => setTimeout(() => { const el = document.getElementById('build-name') as HTMLInputElement | null; el?.focus(); el?.select(); }, 50))}>Rename build</CommandItem>
          {canUndo && <CommandItem value="Undo" onSelect={choose(undo)}>Undo<CommandShortcut>{formatShortcut('Mod+Z')}</CommandShortcut></CommandItem>}
          {canRedo && <CommandItem value="Redo" onSelect={choose(redo)}>Redo<CommandShortcut>{formatShortcut('Mod+Shift+Z')}</CommandShortcut></CommandItem>}
        </CommandGroup>
        {hasParts && (
          <CommandGroup heading="Selection and tools">
            <CommandItem value="Select all" onSelect={choose(() => select(Object.keys(scene.getState().build.instances)))}>Select all<CommandShortcut>{formatShortcut('Mod+A')}</CommandShortcut></CommandItem>
            {hasSelection && <CommandItem value="Clear selection" onSelect={choose(() => select([]))}>Clear selection<CommandShortcut>Esc</CommandShortcut></CommandItem>}
            <CommandItem value={hasSelection ? 'Frame selection' : 'Frame build'} keywords={['zoom', 'fit']} onSelect={choose(() => activeInteraction && activeViewport?.frameBox(activeInteraction.selectionBox()))}>
              {hasSelection ? 'Frame selection' : 'Frame build'}<CommandShortcut>F</CommandShortcut>
            </CommandItem>
            {([['iso', 'Iso view', '0'], ['top', 'Top view', '7'], ['front', 'Front view', '1'], ['right', 'Right view', '3']] as const).map(([v, label, key]) => (
              <CommandItem key={v} value={label} keywords={['camera', 'view']} onSelect={choose(() => activeViewport?.view(v, activeInteraction && scene.getState().selection.length ? activeInteraction.selectionBox() : undefined))}>
                {label}<CommandShortcut>{key}</CommandShortcut>
              </CommandItem>
            ))}
            <CommandItem value="Move tool" keywords={['translate', 'gizmo']} onSelect={choose(() => activeInteraction?.setMode('translate'))}>Move tool<CommandShortcut>W</CommandShortcut></CommandItem>
            <CommandItem value="Rotate tool" keywords={['gizmo']} onSelect={choose(() => activeInteraction?.setMode('rotate'))}>Rotate tool<CommandShortcut>E</CommandShortcut></CommandItem>
            {hasSelection && <CommandItem value="Scale part" keywords={['size', 'resize', 'units']} onSelect={choose(() => openTool('scale'))}>Scale part<CommandShortcut>R</CommandShortcut></CommandItem>}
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
                onSelect={choose(() => run('machine.select', { machineId: m.id }))}>
                Use {machineName(m)}
                <CommandShortcut>{m.buildVolume.x > 0 ? volumeLabel(m.buildVolume, m.buildVolumeShape) : 'Volume unknown'}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Build file">
          <CommandItem value="Save build" keywords={['save', 'download', 'project', 'file', 'keep']} onSelect={choose(saveBuild)}>Save build<CommandShortcut>{formatShortcut('Mod+S')}</CommandShortcut></CommandItem>
          <CommandItem value="Save build as" keywords={['save', 'copy', 'project', 'file']} onSelect={choose(() => saveBuild({ as: true }))}>Save build as…</CommandItem>
          <CommandItem value="Open build" keywords={['open', 'load', 'project', 'file', 'saved']} onSelect={choose(pickProject)}>Open build…</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Add">
          <CommandItem value="Add parts" keywords={['import', 'open', 'file', ...FORMATS.flatMap((f) => [f.label.toLowerCase(), ...f.extensions]), 'zip']} onSelect={choose(openFiles)}>Add parts…<CommandShortcut>{formatShortcut('Mod+O')}</CommandShortcut></CommandItem>
        </CommandGroup>
        <CommandGroup heading="Samples">
          <CommandItem value="Add sample build" keywords={['example', 'demo', 'christmas', 'start']} onSelect={choose(() => addSampleBuild())}>Add sample build</CommandItem>
          <CommandItem value="Browse sample parts…" keywords={['example', 'demo', 'broken', 'issues', 'gallery']} onSelect={choose(() => openAddMenu('samples'))}>Browse sample parts…</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Settings">
          <CommandItem value={`Switch to ${other} theme`} keywords={['theme', 'dark', 'light']} onSelect={choose(() => setTheme(other))}>Switch to {other} theme</CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
