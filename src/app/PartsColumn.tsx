import { useEffect, useState } from 'react';
import { RenameField } from './RenameField';
import { ActionMenu } from './PartMenu';
import { startRename, useRename } from './drawer';
import { useFileDragging } from './drop';
import { Bell, CandyCane, CircleDot, Cookie, FileUp, Gift, Lock, PanelLeftClose, PanelLeftOpen, Plus, Snowflake, Star, TreePine, X, type LucideIcon } from 'lucide-react';
import { useScene, run, select, scene } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { isEditStage } from '../core/stages/stages';
import { partLabel } from '../core/model/diff';
import { loadSampleManifest, type SampleEntry, type SampleIcon } from '../io/samples';
import { loadSamples } from './samples';
import { addShortcut } from './shortcuts';
import { addFiles } from './project';
import { Button } from '../ui/components/button';
import { Kbd } from '../ui/components/kbd';
import { NumberField } from '../ui/components/number-field';
import { SeverityIcon } from '../ui/components/severity';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';
import { ACCEPT } from '../io/formats';

const KEY = 'buildroom.parts';
const WIDTH_KEY = 'buildroom.partsWidth';
const MIN_W = 168, MAX_W = 420, DEFAULT_W = 216;
const loadWidth = () => { const w = Number(localStorage.getItem(WIDTH_KEY)); return w >= MIN_W && w <= MAX_W ? w : DEFAULT_W; };

/** A long name keeps its start and its end ("Oddball Christ…Bauble"): the start shrinks, the last characters stay. */
function MiddleName({ name }: { name: string }) {
  if (name.length <= 14) return <span className="nm-start">{name}</span>;
  const cut = Math.max(name.length - 7, 7);
  return <><span className="nm-start">{name.slice(0, cut)}</span><span className="nm-end">{name.slice(cut)}</span></>;
}
const ICONS: Record<SampleIcon, LucideIcon> = { bauble: CircleDot, star: Star, tree: TreePine, snowflake: Snowflake, gingerbread: Cookie, bell: Bell, 'candy-cane': CandyCane, gift: Gift };

/** Open the file dialog and add the chosen files as parts (Add, Ctrl+O, the palette); a saved build opens as the build. */
export function openFiles() {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = ACCEPT;
  input.onchange = () => { const files = [...(input.files ?? [])]; if (files.length) void addFiles(files); };
  input.click();
}

/**
 * The parts of the build, in every stage, between the rail and the viewport: status, name, copies and lock.
 * Click selects the part's copies; the stepper shows on hover in edit stages. "Add" opens files or samples.
 */
export function PartsColumn() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === 'hidden');
  useEffect(() => { localStorage.setItem(KEY, hidden ? 'hidden' : 'shown'); }, [hidden]);
  const [width, setWidth] = useState(loadWidth);
  useEffect(() => { localStorage.setItem(WIDTH_KEY, String(width)); }, [width]);
  const dragging = useFileDragging();
  const rename = useRename();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number }>();
  useEffect(() => addShortcut((e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'o') return false;
    openFiles();
    return true;
  }), []);
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  const editable = useScene((s) => isEditStage(s.stage));
  const error = useScene((s) => s.error);
  const issues = useIssues((s) => s.issues);
  const list = Object.values(parts);

  if (hidden) {
    return (
      <div className="parts-col collapsed">
        <Tooltip>
          <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Show parts" onClick={() => setHidden(false)}><PanelLeftOpen /></Button></TooltipTrigger>
          <TooltipContent side="right">Show parts</TooltipContent>
        </Tooltip>
        {list.length > 0 && <span className="parts-col-count" aria-hidden="true">{list.length}</span>}
      </div>
    );
  }

  const worst = (pid: string) => {
    const own = issues.filter((i) => i.partId === pid);
    return own.some((i) => i.severity === 'error') ? 'error' : own.some((i) => i.severity === 'warning') ? 'warning' : undefined;
  };
  return (
    <aside className={`parts-col${dragging ? ' dropping' : ''}`} aria-label="Parts" style={{ flexBasis: width }}>
      <WidthHandle width={width} set={setWidth} />
      <header>
        <h2>Parts{list.length > 0 && <span className="muted"> {list.length}</span>}</h2>
        <AddMenu />
        <Button variant="ghost" size="icon-xs" aria-label="Hide parts" title="Hide parts" onClick={() => setHidden(true)}><PanelLeftClose /></Button>
      </header>
      {error && (
        <div className="parts-col-error" role="alert">
          <SeverityIcon severity="error" className="size-3.5" /><span>{error}</span>
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={() => scene.setState({ error: undefined })}><X /></Button>
        </div>
      )}
      {list.length === 0 ? <p className="empty">Drop STL or 3MF files on the plate.</p> : (
        <ul className="parts-col-list">{list.map((p) => {
          const own = Object.values(instances).filter((i) => i.partId === p.id);
          const locked = own.filter((i) => i.locked).length;
          const picked = own.length > 0 && own.every((i) => selection.includes(i.id));
          const sev = worst(p.id);
          const label = partLabel(p.name);
          const pick = (e: React.MouseEvent) => {
            const ids = own.map((i) => i.id);
            // Shift or Ctrl/Cmd adds this part's copies to the selection (or takes them out)
            if (e.shiftKey || e.ctrlKey || e.metaKey) select(picked ? selection.filter((id) => !ids.includes(id)) : [...new Set([...selection, ...ids])]);
            else select(ids);
          };
          return (
            <li key={p.id} className={`${picked ? 'picked' : ''}${own.length > 1 ? ' multi' : ''}`}
              onContextMenu={(e) => { e.preventDefault(); if (!picked) select(own.map((i) => i.id)); setMenuAt({ x: e.clientX, y: e.clientY }); }}>
              <span className="sev">{sev && <SeverityIcon severity={sev} className="size-3.5" />}</span>
              {rename.partId === p.id && rename.where === 'list' ? <RenameField partId={p.id} className="flex-1" /> : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button className="name" aria-pressed={picked} aria-label={label} onClick={pick} onDoubleClick={() => startRename(p.id, 'list')}
                      onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); startRename(p.id, 'list'); } }}><MiddleName name={label} /></button>
                  </TooltipTrigger>
                  <TooltipContent side="right">{label}<Kbd>F2</Kbd></TooltipContent>
                </Tooltip>
              )}
              {locked > 0 && <span className="lk" title={`${locked} locked`} aria-label={`${locked} locked`}><Lock className="size-3" /></span>}
              {own.length > 1 && <span className="q" aria-label={`${own.length} copies`}>×{own.length}</span>}
              {editable && rename.partId !== p.id && (
                <span className="qty">
                  <Button variant="ghost" size="icon-xs" aria-label={`Fewer ${p.name}`} disabled={own.length <= 1} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length - 1 })}>−</Button>
                  <NumberField label={`Quantity of ${p.name}`} size="sm" className="w-9" value={own.length} digits={0} min={1} max={5000} onCommit={(v) => run('parts.setQuantity', { partId: p.id, quantity: Math.round(v) })} />
                  <Button variant="ghost" size="icon-xs" aria-label={`More ${p.name}`} onClick={() => run('parts.setQuantity', { partId: p.id, quantity: own.length + 1 })}>+</Button>
                </span>
              )}
            </li>
          );
        })}</ul>
      )}
      {dragging && <div className="parts-col-drop" aria-hidden="true">Drop files to add parts</div>}
      <ActionMenu at={menuAt} fixed onClose={() => setMenuAt(undefined)} />
      {import.meta.env.DEV && <div className="toolrow"><Button variant="outline" size="xs" onClick={() => run('debug.addTestBox')}>Add test box</Button></div>}
    </aside>
  );
}

/** Drag the column's right edge to resize it (remembered); double-click resets, arrow keys step 16 px. */
function WidthHandle({ width, set }: { width: number; set(w: number): void }) {
  const clamp = (w: number) => Math.min(MAX_W, Math.max(MIN_W, Math.round(w)));
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = width;
    const move = (ev: PointerEvent) => set(clamp(w0 + ev.clientX - x0));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="parts-col-handle" role="separator" aria-orientation="vertical" aria-label="Resize the parts list (double-click resets)" tabIndex={0}
      aria-valuenow={width} aria-valuemin={MIN_W} aria-valuemax={MAX_W} title="Drag to resize · double-click to reset" onPointerDown={onDown} onDoubleClick={() => set(DEFAULT_W)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') set(clamp(width + 16));
        else if (e.key === 'ArrowLeft') set(clamp(width - 16));
        else return;
        e.preventDefault();
      }} />
  );
}

/** "Add": files first, then the built-in samples, one click each. */
function AddMenu() {
  const [open, setOpen] = useState(false);
  const [samples, setSamples] = useState<SampleEntry[]>();
  useEffect(() => { if (open && !samples) loadSampleManifest().then((m) => setSamples(m.samples), () => setSamples([])); }, [open, samples]);
  const group = (g: SampleEntry['group']) => samples?.filter((s) => s.group === g) ?? [];
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size="xs" className="ml-auto"><Plus />Add</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" className="w-60" aria-label="Add parts">
        <DropdownMenuItem onSelect={openFiles}><FileUp />Files…<DropdownMenuShortcut>{formatShortcut('Mod+O')}</DropdownMenuShortcut></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void loadSamples('starter')}><Gift />Sample build</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void loadSamples('issues', 'inspect')}><Gift />Samples with issues</DropdownMenuItem>
        {([['clean', 'Samples'], ['issues', 'Samples with an issue']] as const).map(([g, title]) => group(g).length > 0 && (
          <DropdownMenuGroup key={g} aria-label={title}>
            <DropdownMenuLabel>{title}</DropdownMenuLabel>
            {group(g).map((s) => { const I = ICONS[s.icon]; return <DropdownMenuItem key={s.id} aria-description={s.description} onSelect={() => void loadSamples([s.id])}><I />{s.name}</DropdownMenuItem>; })}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
