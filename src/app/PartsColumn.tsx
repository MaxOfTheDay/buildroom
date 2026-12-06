import { useEffect, useRef, useState } from 'react';
import { RenameField } from './RenameField';
import { ActionMenu, isMenuKey } from './PartMenu';
import { startRename, useRename } from './drawer';
import { useFileDragging } from './drop';
import { Bell, CandyCane, CircleDot, Cookie, FileUp, Gift, Lock, PanelLeftClose, PanelLeftOpen, Plus, Snowflake, Star, TreePine, type LucideIcon } from 'lucide-react';
import { useScene, run, select } from '../core/model/store';
import { PartInspector } from './PartInspector';
import { drawerStore } from './drawer';
import { useIssues } from '../core/issues/store';
import { partLabel } from '../core/model/diff';
import { loadSampleManifest, type SampleEntry, type SampleIcon } from '../io/samples';
import { loadSamples } from './samples';
import { addFiles } from './project';
import { Button } from '../ui/components/button';
import { SeverityMark } from '../ui/components/severity';
import { showIssue } from './IssuesTray';
import type { Issue } from '../core/model/types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '../ui/components/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger, TruncatedTooltip } from '../ui/components/tooltip';
import { formatShortcut } from './palette-format';
import { ACCEPT } from '../io/formats';
import { PaneHandle, usePane, type PaneSpec } from './Pane';
import { setHover, useHover } from '../core/model/hover';

const PANE: PaneSpec = { id: 'parts', min: 200, max: 420, initial: 240, label: 'parts list' };
/**
 * The selected part under the list. By default the split follows content (app.css "parts column split"): the list
 * and the inspector each take what they need, and only when both need more than there is do they share the height
 * and scroll. Dragging the split line gives the inspector a height of the user's; a double-click goes back to content.
 */
const INSPECTOR: PaneSpec = { id: 'partSplit', min: 120, max: 900, initial: 0, label: 'selected part' };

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
 * Click selects the part's copies. Rows show, they don't edit: nothing appears or moves on hover (copies are set on
 * the part card), and the name's tooltip shows only when the name is cut off. "Add" opens files or samples.
 */
export function PartsColumn() {
  const [pane, setPane] = usePane(PANE);
  const hidden = pane.hidden;
  const setHidden = (h: boolean) => setPane({ ...pane, hidden: h });
  const [insp, setInsp] = usePane(INSPECTOR);
  const inspector = useRef<HTMLDivElement>(null);
  // the selected part's tools and numbers live here: picking a tool or Move/Rotate brings a hidden column back
  useEffect(() => drawerStore.subscribe((s, p) => { if ((s.tool && s.nonce !== p.nonce) || (s.mode !== p.mode && s.mode !== 'select') || s.unitsAsk !== p.unitsAsk) setPane((v) => ({ ...v, hidden: false })); }), [setPane]);
  const stage = useScene((s) => s.stage);
  const hasSelection = useScene((s) => s.selection.some((id) => s.build.instances[id]));
  const dragging = useFileDragging();
  const rename = useRename();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number }>();
  const parts = useScene((s) => s.build.parts);
  const instances = useScene((s) => s.build.instances);
  const selection = useScene((s) => s.selection);
  // the copy under the pointer in the viewport lights its part's row
  const hoverInstance = useHover((h) => h.instance);
  const hoveredPart = useScene((s) => (hoverInstance ? s.build.instances[hoverInstance]?.partId : undefined));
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

  /** The part's most severe issue (errors first) and how many more it has, for its status mark. */
  const worst = (pid: string) => {
    const own = issues.filter((i) => i.partId === pid && i.severity !== 'info');
    const top = own.find((i) => i.severity === 'error') ?? own[0];
    return top ? { ...top, more: own.length - 1 } : undefined;
  };
  const markLabel = (i: Issue & { more: number }) => i.more > 0 ? `${i.message} (+${i.more} more)` : i.message;
  return (
    <aside className={`parts-col${dragging ? ' dropping' : ''}`} aria-label="Parts" style={{ flexBasis: pane.size }}>
      <PaneHandle spec={PANE} edge="right" state={pane} set={setPane} />
      <header>
        <h2>Parts{list.length > 0 && <span className="muted"> {list.length}</span>}</h2>
        <AddMenu />
        <Button variant="ghost" size="icon-xs" aria-label="Hide parts" title="Hide parts" onClick={() => setHidden(true)}><PanelLeftClose /></Button>
      </header>
      <div className="parts-col-split" style={{ '--list-rows': Math.min(list.length, 4) || 1, ...(insp.size ? { '--inspector-h': `${insp.size}px` } : {}) } as React.CSSProperties}>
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
            <li key={p.id} className={`${picked ? 'picked' : ''}${own.length > 1 ? ' multi' : ''}${hoveredPart === p.id ? ' hovered' : ''}`}
              onPointerEnter={() => setHover({ part: p.id })} onPointerLeave={() => setHover({})}
              onContextMenu={(e) => { e.preventDefault(); if (!picked) select(own.map((i) => i.id));
                // from the keyboard there is no pointer: open below the row
                const r = e.currentTarget.getBoundingClientRect(), key = e.button === 0 && !e.clientX && !e.clientY;
                setMenuAt(key ? { x: r.left + 24, y: r.bottom } : { x: e.clientX, y: e.clientY }); }}
              onKeyDown={(e) => {
                if (!isMenuKey(e)) return;
                e.preventDefault();
                if (!picked) select(own.map((i) => i.id));
                const r = e.currentTarget.getBoundingClientRect();
                setMenuAt({ x: r.left + 24, y: r.bottom });
              }}>
              <span className="sev">{sev && <SeverityMark severity={sev.severity} label={markLabel(sev)} onShow={() => { select(own.map((i) => i.id)); showIssue(sev); }} />}</span>
              {rename.partId === p.id && rename.where === 'list' ? <RenameField partId={p.id} className="flex-1" /> : (
                <TruncatedTooltip content={label}>
                  <button className="name" aria-pressed={picked} aria-label={label} onClick={pick} onDoubleClick={() => startRename(p.id, 'list')}
                    onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); e.stopPropagation(); startRename(p.id, 'list'); } }}><MiddleName name={label} /></button>
                </TruncatedTooltip>
              )}
              {locked > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild><span className="lk" aria-label={`${locked} locked`}><Lock className="size-3" aria-hidden /></span></TooltipTrigger>
                  <TooltipContent side="right">{locked === own.length ? 'Locked' : `${locked} of ${own.length} copies locked`}</TooltipContent>
                </Tooltip>
              )}
              {own.length > 1 && <span className="q" aria-label={`${own.length} copies`}>×{own.length}</span>}
            </li>
          );
        })}</ul>
      )}
      {hasSelection && (
        // Enter on the split line is ignored: the selected part shows whenever something is selected
        <div className="parts-col-inspector" ref={inspector}>
          <PaneHandle spec={INSPECTOR} edge="top" state={insp} set={(s) => setInsp({ ...s, hidden: false })} measure={() => inspector.current?.offsetHeight ?? 0} />
          <PartInspector stage={stage} />
        </div>
      )}
      </div>
      {dragging && <div className="parts-col-drop" aria-hidden="true">Drop files to add parts</div>}
      <ActionMenu at={menuAt} fixed onClose={() => setMenuAt(undefined)} />
      {import.meta.env.DEV && <div className="toolrow"><Button variant="outline" size="xs" onClick={() => run('debug.addTestBox')}>Add test box</Button></div>}
    </aside>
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
