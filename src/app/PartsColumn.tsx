import { useEffect, useRef, useState } from 'react';
import { EditableName } from '../ui/components/editable-name';
import { ActionMenu, isMenuKey } from './PartMenu';
import { startRename, stopRename, useRename } from './drawer';
import { useFileDragging } from './drop';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useScene, run, select } from '../core/model/store';
import { PartInspector } from './PartInspector';
import { drawerStore } from './drawer';
import { useIssues } from '../core/issues/store';
import { hide, show, useVisibility } from '../core/model/visibility';
import { IconButton } from '../ui/components/icon-button';
import { partLabel } from '../core/model/diff';
import { AddMenu, useAddMenuOpen } from './AddMenu';
import { addFiles } from './project';
import { Button } from '../ui/components/button';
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
  return <><span className="nm-start">{name.slice(0, cut)}</span><span className="nm-end">{name.slice(cut)}</span></>;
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
  // the copy under the pointer in the viewport lights its part's row
  const hoverInstance = useHover((h) => h.instance);
  const hoveredPart = useScene((s) => (hoverInstance ? s.build.instances[hoverInstance]?.partId : undefined));
  const issues = useIssues((s) => s.issues);
  const hiddenSet = useVisibility((s) => s.hidden);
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
        <ul className="parts-col-list">{list.map((p) => {
          const own = Object.values(instances).filter((i) => i.partId === p.id);
          const locked = own.filter((i) => i.locked).length;
          const hiddenN = own.filter((i) => hiddenSet.has(i.id)).length;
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
            <li key={p.id} className={`${picked ? 'picked' : ''}${own.length > 1 ? ' multi' : ''}${hoveredPart === p.id ? ' hovered' : ''}${hiddenN ? ' off' : ''}${hiddenN && hiddenN === own.length ? ' all-off' : ''}`}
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
              <EditableName className="name" value={p.name} display={<MiddleName name={label} />} tooltip={label} label="Part name" aria-label={label} aria-pressed={picked}
                editing={rename.partId === p.id && rename.where === 'list'} onEditingChange={(on) => (on ? startRename(p.id, 'list') : stopRename())}
                onRename={(name) => void run('parts.rename', { partId: p.id, name })} onClick={pick} fieldClassName="flex-1" />
              {locked > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild><span className="lk" aria-label={`${locked} locked`}><Lock className="size-3" aria-hidden /></span></TooltipTrigger>
                  <TooltipContent side="right">{locked === own.length ? 'Locked' : `${locked} of ${own.length} copies locked`}</TooltipContent>
                </Tooltip>
              )}
              {own.length > 1 && <span className="q" aria-label={`${own.length} copies`}>×{own.length}</span>}
              {/* visibility: a reserved column, so showing the eye on hover or selection never moves the name (rule 10);
                  it stays shown while any copy is hidden */}
              <IconButton surface="ghost" className="eye" tooltipSide="right"
                label={hiddenN === 0 ? 'Hide' : hiddenN === own.length ? 'Show' : `Show (${hiddenN} of ${own.length} hidden)`}
                icon={hiddenN ? <EyeOff /> : <Eye />}
                onClick={(e) => { e.stopPropagation(); const ids = own.map((i) => i.id); if (hiddenN) show(ids); else hide(ids); }} />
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
