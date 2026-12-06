import { Fragment, useEffect, useRef, useState } from 'react';
import { EditableName } from '../ui/components/editable-name';
import { ActionMenu, isMenuKey } from './PartMenu';
import { startRename, stopRename, useRename } from './drawer';
import { useFileDragging } from './drop';
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock } from 'lucide-react';
import { scene, useScene, run, select } from '../core/model/store';
import { PartInspector } from './PartInspector';
import { drawerStore } from './drawer';
import { useIssues } from '../core/issues/store';
import { hide, show, useVisibility } from '../core/model/visibility';
import { IconButton } from '../ui/components/icon-button';
import { partLabel } from '../core/model/diff';
import { AddMenu, useAddMenuOpen } from './AddMenu';
import { addFiles } from './project';
import { Button } from '../ui/components/button';
import { ListRow, RowList, type RowProps } from '../ui/components/list-row';
import { SeverityMark } from '../ui/components/severity';
import { showIssue } from './IssuesTray';
import type { Issue } from '../core/model/types';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { ACCEPT } from '../io/formats';
import { PaneHandle, PaneRail, PaneToggle, usePane, type PaneSpec } from './Pane';
import { setHover, useHover } from '../core/model/hover';
import { issueText } from '../core/issues/copy';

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
  // each half is a flex item, which drops a space at its edge: keep one at the split as a no-break space
  const edge = (t: string) => t.replace(/^ | $/g, '\u00a0');
  return <><span className="nm-start">{edge(name.slice(0, cut))}</span><span className="nm-end">{edge(name.slice(cut))}</span></>;
}

/**
 * A list row that lights up while its copy (or, for a part row, one of its copies) is under the pointer in the
 * viewport. Only the rows whose state changes re-render: the column itself doesn't follow the hover, so moving over
 * the viewport no longer re-renders every row and the selected part below (150 parts: ~60 ms per hovered part).
 */
function HoverRow({ part, instance, open, ...row }: RowProps & Omit<React.ComponentProps<'li'>, 'onClick'> & { part?: string; instance?: string; open?: boolean }) {
  const hovered = useHover((h) => !!h.instance && (instance ? h.instance === instance
    // the part's row, unless its copies are open: then the copy's own row lights
    : !open && scene.getState().build.instances[h.instance]?.partId === part));
  return <ListRow hovered={hovered} {...row} />;
}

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
  const addOpen = useAddMenuOpen(); // the Add menu opened from elsewhere (empty viewport, palette) needs its button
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
  const issues = useIssues((s) => s.issues);
  const hiddenSet = useVisibility((s) => s.hidden);
  // which parts show their copies (UI state: not saved, never opened by a selection)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const list = Object.values(parts);

  if (pane.hidden && !addOpen) {
    return (
      <PaneRail spec={PANE} side="left" state={pane} set={setPane}>
        {list.length > 0 && <span className="parts-col-count" aria-hidden="true">{list.length}</span>}
      </PaneRail>
    );
  }

  /** The part's most severe issue (errors first) and how many more it has, for its status mark. */
  const worst = (pid: string) => {
    const own = issues.filter((i) => i.partId === pid && i.severity !== 'info');
    const top = own.find((i) => i.severity === 'error') ?? own[0];
    return top ? { ...top, more: own.length - 1 } : undefined;
  };
  /** A copy's own most severe issue (placement, volume: issues that name the copy). */
  const worstCopy = (iid: string) => {
    const own = issues.filter((i) => i.instanceId === iid && i.severity !== 'info');
    const top = own.find((i) => i.severity === 'error') ?? own[0];
    return top ? { ...top, more: own.length - 1 } : undefined;
  };
  const toggle = (pid: string) => setExpanded((cur) => { const next = new Set(cur); if (!next.delete(pid)) next.add(pid); return next; });
  const markLabel = (i: Issue & { more: number }) => i.more > 0 ? `${issueText(i)} (+${i.more} more)` : issueText(i);
  return (
    <aside className={`parts-col${dragging ? ' dropping' : ''}`} aria-label="Parts" style={{ flexBasis: pane.size }}>
      <PaneHandle spec={PANE} edge="right" state={pane} set={setPane} />
      <PaneToggle spec={PANE} side="left" state={pane} set={setPane} />
      <header>
        <h2>Parts{list.length > 0 && <span className="muted"> {list.length}</span>}</h2>
        <AddMenu />
      </header>
      <div className="parts-col-split" style={{ '--list-rows': Math.min(list.length, 4) || 1, ...(insp.size ? { '--inspector-h': `${insp.size}px` } : {}) } as React.CSSProperties}>
      {list.length === 0 ? null : (
        <RowList className="parts-col-list" aria-label="Parts">{list.map((p) => {
          const own = Object.values(instances).filter((i) => i.partId === p.id);
          const ids = own.map((i) => i.id);
          const locked = own.filter((i) => i.locked).length;
          const hiddenN = own.filter((i) => hiddenSet.has(i.id)).length;
          // a part row has three states: none, some (a copy picked in the viewport or below) and all of its copies
          const selectedN = own.filter((i) => selection.includes(i.id)).length;
          const picked = own.length > 0 && selectedN === own.length;
          const some = selectedN > 0 && !picked;
          const open = own.length > 1 && expanded.has(p.id);
          const sev = worst(p.id);
          const label = partLabel(p.name);
          const pick = (e: React.MouseEvent) => {
            // Shift or Ctrl/Cmd adds this part's copies to the selection (or takes them out)
            if (e.shiftKey || e.ctrlKey || e.metaKey) select(picked ? selection.filter((id) => !ids.includes(id)) : [...new Set([...selection, ...ids])]);
            else select(ids);
          };
          const menuFor = (e: React.MouseEvent | React.KeyboardEvent, want: string[]) => {
            if (!want.every((id) => selection.includes(id))) select(want);
            // from the keyboard there is no pointer: open below the row
            const r = e.currentTarget.getBoundingClientRect(), key = !('clientX' in e) || (e.button === 0 && !e.clientX && !e.clientY);
            setMenuAt(key ? { x: r.left + 24, y: r.bottom } : { x: e.clientX, y: e.clientY });
          };
          return (
            <Fragment key={p.id}>
            {/* the whole row selects the part (docs/design-system.md "Rows"); chevron, status mark and eye are its own controls */}
            <HoverRow part={p.id} open={open} className={`part${own.length > 1 ? ' multi' : ''}${hiddenN ? ' off' : ''}${hiddenN && hiddenN === own.length ? ' all-off' : ''}`}
              selected={picked} partly={some} onActivate={pick}
              onPointerEnter={() => setHover({ part: p.id })} onPointerLeave={() => setHover({})}
              onContextMenu={(e) => { e.preventDefault(); menuFor(e, ids); }}
              onKeyDown={(e) => { if (!isMenuKey(e)) return; e.preventDefault(); menuFor(e, ids); }}>
              {/* copies open from here only, never by themselves (calm rule): a reserved column, empty for one copy */}
              <span className="tw">{own.length > 1 && <IconButton surface="ghost" className="twisty" data-row-toggle tooltipSide="right" label={open ? 'Hide copies' : 'Show copies'} aria-expanded={open}
                icon={open ? <ChevronDown /> : <ChevronRight />} onClick={(e) => { e.stopPropagation(); toggle(p.id); }} />}</span>
              <span className="sev">{sev && <SeverityMark severity={sev.severity} label={markLabel(sev)} onShow={() => { select(ids); showIssue(sev); }} />}</span>
              <EditableName className="name" value={p.name} display={<MiddleName name={label} />} tooltip={label} label="Part name" aria-label={label} aria-pressed={picked}
                editing={rename.partId === p.id && rename.where === 'list'} onEditingChange={(on) => (on ? startRename(p.id, 'list') : stopRename())}
                onRename={(name) => void run('parts.rename', { partId: p.id, name })} data-row-main fieldClassName="flex-1" />
              {locked > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild><span className="lk" aria-label={`${locked} locked`}><Lock className="size-3" aria-hidden /></span></TooltipTrigger>
                  <TooltipContent side="right">{locked === own.length ? 'Locked' : `${locked} of ${own.length} copies locked`}</TooltipContent>
                </Tooltip>
              )}
              {/* the count is always ×N; with some copies selected the row's fill says so and the label says how many */}
              {own.length > 1 && <span className="q" aria-label={some ? `${own.length} copies, ${selectedN} selected` : `${own.length} copies`}>×{own.length}</span>}
              {/* visibility: a reserved column, so showing the eye on hover or selection never moves the name (rule 10);
                  it stays shown while any copy is hidden */}
              <IconButton surface="ghost" className="eye" tooltipSide="right"
                label={hiddenN === 0 ? (own.length > 1 ? 'Hide all copies' : 'Hide') : hiddenN === own.length ? 'Show' : `Show (${hiddenN} of ${own.length} hidden)`}
                icon={hiddenN ? <EyeOff /> : <Eye />}
                onClick={(e) => { e.stopPropagation(); if (hiddenN) show(ids); else hide(ids); }} />
            </HoverRow>
            {open && own.map((c, k) => {
              const on = selection.includes(c.id), off = hiddenSet.has(c.id), csev = worstCopy(c.id);
              const pickCopy = (e: React.MouseEvent) => {
                if (e.shiftKey || e.ctrlKey || e.metaKey) select(on ? selection.filter((id) => id !== c.id) : [...selection, c.id]);
                else select([c.id]);
              };
              return (
                <HoverRow key={c.id} instance={c.id} level={2} className={`copy${off ? ' off all-off' : ''}`} selected={on} onActivate={pickCopy}
                  onPointerEnter={() => setHover({ instance: c.id })} onPointerLeave={() => setHover({})}
                  onContextMenu={(e) => { e.preventDefault(); menuFor(e, [c.id]); }}
                  onKeyDown={(e) => { if (!isMenuKey(e)) return; e.preventDefault(); menuFor(e, [c.id]); }}>
                  <span className="tw" />
                  <span className="sev">{csev && <SeverityMark severity={csev.severity} label={markLabel(csev)} onShow={() => { select([c.id]); showIssue(csev); }} />}</span>
                  <Button variant="row" size="inline" className="name" data-row-main aria-pressed={on}>Copy {k + 1}</Button>
                  {c.locked && <span className="lk" aria-label="Locked"><Lock className="size-3" aria-hidden /></span>}
                  <IconButton surface="ghost" className="eye" tooltipSide="right" label={off ? 'Show' : 'Hide'} icon={off ? <EyeOff /> : <Eye />}
                    onClick={(e) => { e.stopPropagation(); if (off) show([c.id]); else hide([c.id]); }} />
                </HoverRow>
              );
            })}
            </Fragment>
          );
        })}</RowList>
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
