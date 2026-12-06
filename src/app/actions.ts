/**
 * The action registry (CLAUDE.md §8a rule 2): one entry per thing a user can do from a toolbar, menu, key or
 * the palette. The part strip, the part card, the right-click menu, the palette, the keyboard and tooltips all
 * render from here, so they cannot disagree on a label, a key, when it applies or what it does.
 *
 * - `visible`: offered here at all (stage, selection). Hidden actions are left out, not greyed.
 * - `disabled`: offered but cannot run now; the string says why (tooltip, palette).
 * - `run`: does it. Actions with parameters open their tool (preview before commit), never apply defaults.
 * - `commandId`: the scene command it wraps, so the palette does not list it twice.
 */
import { previewNeedsShow, showPreview } from './preview-view';
import * as React from 'react';
import { ArrowDownToDot, ArrowDownToLine, Copy, CopyCheck, Eye, EyeOff, FilePlus, FileUp, Focus, FolderOpen, Gift, HardDrive, History, House, Layers2, Info, Keyboard, LayoutGrid, Lock, LockOpen, MonitorDown, MousePointer2, Move, Pencil, RefreshCw, RotateCw, Save, SaveAll, Scan, Scissors, Tag, Trash2, Wrench, type LucideIcon } from 'lucide-react';
import { openPalette } from './palette-store';
import { isLayerView, layerView, sectionStore } from './section';
import { announce, run, scene, select, setStage } from '../core/model/store';
import { useScene } from '../core/model/store';
import { issuesStore, useIssues } from '../core/issues/store';
import { hiddenIds, hide, isolate, showAll, useVisibility } from '../core/model/visibility';
import { isEditStage } from '../core/stages/stages';
import { startPreview } from '../core/commands/preview';
import type { Build, Id, StageId } from '../core/model/types';
import { copiesOf, isPartial, selectionScope } from '../core/model/scope';
import type { CameraView } from '../viewport/viewport';
import { Icon, type IconName } from '../ui/icons';
import { closeTool, drawerStore, openTool, setEditMode, startRename, useDrawerRequest, type Tool } from './drawer';
import type { GizmoMode } from '../viewport/interaction';
import { activeInteraction, activeViewport } from './ViewportHost';
import { pickProject, saveBuild } from './project';
import { addSampleBuild } from './samples';
import { openAddMenu } from './AddMenu';
import { openFiles } from './PartsColumn';
import { layFlatOn, layFlatStore, startFacePick, stopFacePick, useLayFlat, type FaceHit } from './lay-flat';
import { setAboutOpen } from './about';
import { HISTORY_KEYS, setHistoryOpen } from './history-menu';
import { install, installWay } from './install';
import { keepInBrowser, offerPersist } from './storage';
import { setUpdateOpen, updateStore } from './updates';

/** What every action reads to decide whether it applies. Built from the stores in one place. */
export interface ActionContext {
  build: Readonly<Build>;
  stage: StageId;
  editing: boolean;
  /** selected copies that exist */
  ids: Id[];
  /** their parts */
  partIds: Id[];
  tool?: Tool;
  mode: GizmoMode;
  repairable: boolean;
  allLocked: boolean;
  hasParts: boolean;
  /** copies hidden in the viewport (view state, src/core/model/visibility.ts) */
  hidden: number;
  /** Lay flat is waiting for a click on a face */
  facePick: boolean;
  /** the face under the right-click that opened the menu */
  menuFace?: FaceHit;
}

export type ActionGroup = 'mode' | 'tool' | 'part' | 'view' | 'file' | 'add' | 'app';

export interface Action {
  id: string;
  group: ActionGroup;
  label: string | ((c: ActionContext) => string);
  /** what it acts on, after the label in tooltips and the palette ("Frame selection") */
  detail?(c: ActionContext): string;
  icon: LucideIcon | IconName | ((c: ActionContext) => LucideIcon);
  /** 'V', 'Mod+D', 'Delete', 'F2' … one key or chord, shown in tooltips, menus and the palette and bound globally. */
  keys?: string;
  /** extra words the palette matches */
  keywords?: string[];
  commandId?: string;
  visible?(c: ActionContext): boolean;
  disabled?(c: ActionContext): string | undefined;
  pressed?(c: ActionContext): boolean;
  run(c: ActionContext): unknown;
  /** first-run guide: where it is introduced and one line on what it is for */
  explore?: { group: StageId; hint: string };
}

// ---------------------------------------------------------------- context

const PART_TOOL_STAGES: StageId[] = ['inspect', 'place'];

export function actionContext(): ActionContext {
  const s = scene.getState();
  const ids = s.selection.filter((id) => s.build.instances[id]);
  const partIds = [...new Set(ids.map((id) => s.build.instances[id].partId))];
  const parts = new Set(partIds);
  const d = drawerStore.getState();
  return {
    build: s.build,
    stage: s.stage,
    editing: isEditStage(s.stage),
    ids,
    partIds,
    tool: d.tool,
    mode: d.mode,
    repairable: issuesStore.getState().issues.some((i) => i.fixCommandId === 'parts.repair' && !!i.partId && parts.has(i.partId)),
    allLocked: ids.length > 0 && ids.every((id) => s.build.instances[id].locked),
    hasParts: Object.keys(s.build.instances).length > 0,
    hidden: hiddenIds().length,
    facePick: layFlatStore.getState().picking,
    menuFace: layFlatStore.getState().menuFace,
  };
}

/** The context, re-rendered when the build, selection, stage, tool, mode or issues change. */
export function useActionContext(): ActionContext {
  useScene((s) => s.build);
  useScene((s) => s.selection);
  useScene((s) => s.stage);
  useDrawerRequest();
  useIssues((s) => s.issues);
  useVisibility((s) => s.hidden);
  useLayFlat((s) => s.picking);
  return actionContext();
}

// ---------------------------------------------------------------- entries

const needsSelection = (c: ActionContext) => c.ids.length > 0;
const editsSelection = (c: ActionContext) => c.editing && c.ids.length > 0;
/** Why a change to the selected copies can't run: every one of them is locked (a mixed selection changes the unlocked ones). */
const lockedReason = (verb: string) => (c: ActionContext) => (c.allLocked ? (c.ids.length === 1 ? `This copy is locked: unlock to ${verb} it` : `These copies are locked: unlock to ${verb} them`) : undefined);
/** Runs a command on the unlocked copies and says in its toast how many locked ones stayed. */
async function runOnUnlocked(c: ActionContext, id: string, params?: unknown) {
  const locked = c.ids.filter((i) => c.build.instances[i]?.locked).length;
  const ok = await run(id, params);
  if (!ok || !locked) return;
  const note = `${locked} locked ${locked === 1 ? 'copy' : 'copies'} stayed`;
  const r = scene.getState().result;
  if (r && r.entry > 0) scene.setState({ result: { ...r, text: `${r.text} · ${note}` } });
  else announce(note, { tone: 'info' });
}
// F while a preview runs partly or wholly out of view shows the preview (the bar says so); otherwise the selection
const frameSelection = () => { if (previewNeedsShow()) { showPreview(); return; } if (activeInteraction) activeViewport?.frameBox(activeInteraction.selectionBox()); };
const goView = (v: CameraView) => () => {
  const i = activeInteraction;
  activeViewport?.view(v, i && scene.getState().selection.length ? i.selectionBox() : undefined);
};
const toggleTool = (t: Tool) => (c: ActionContext) => (c.tool === t ? closeTool() : openTool(t));
/** Picking a mode ends the open part tool: the strip has one active tool. */
const pickMode = (m: GizmoMode) => () => { closeTool(); setEditMode(m); };

/**
 * The one active tool of the part strip: an open part tool (Scale, Cut, Label) wins over the edit mode, which
 * comes back when the tool closes. Modes and part tools (`EXCLUSIVE_GROUPS`) are one radio group: exactly one
 * shows as checked. View toggles (Section, …) are independent on/off states and use `pressed`.
 */
export const activeTool = (c: Pick<ActionContext, 'tool' | 'mode'>): Tool | GizmoMode => c.tool ?? c.mode;
export const EXCLUSIVE_GROUPS: readonly ActionGroup[] = ['mode', 'tool'];

const ACTIONS: Action[] = [
  // modes: what a drag does
  { id: 'mode.select', group: 'mode', label: 'Select', icon: MousePointer2, keys: 'V', keywords: ['pointer'], pressed: (c) => activeTool(c) === 'select', run: pickMode('select') },
  { id: 'mode.move', group: 'mode', label: 'Move', icon: Move, keys: 'W', keywords: ['translate', 'gizmo'], pressed: (c) => activeTool(c) === 'translate', run: pickMode('translate') },
  { id: 'mode.rotate', group: 'mode', label: 'Rotate', icon: RotateCw, keys: 'E', keywords: ['turn', 'gizmo'], pressed: (c) => activeTool(c) === 'rotate', run: pickMode('rotate') },

  // part tools: open in the panel with a live preview
  { id: 'tool.scale', group: 'tool', label: 'Scale part', icon: 'scale', keys: 'R', keywords: ['size', 'resize', 'shrinkage', 'percent'],
    visible: (c) => PART_TOOL_STAGES.includes(c.stage) && needsSelection(c), pressed: (c) => c.tool === 'scale', run: toggleTool('scale') },
  { id: 'tool.cut', group: 'tool', label: 'Cut', icon: Scissors, keys: 'C', keywords: ['split', 'plane'],
    visible: (c) => PART_TOOL_STAGES.includes(c.stage) && needsSelection(c), pressed: (c) => c.tool === 'cut',
    // one plane through one shape: with several parts selected Cut stays in place, disabled, and says why
    disabled: (c) => (c.partIds.length > 1 && c.tool !== 'cut' ? 'Select copies of one part to cut it' : undefined), run: toggleTool('cut') },
  { id: 'tool.label', group: 'tool', label: 'Label', icon: Tag, keys: 'T', keywords: ['text', 'engrave', 'serial'],
    visible: (c) => PART_TOOL_STAGES.includes(c.stage) && needsSelection(c), pressed: (c) => c.tool === 'label', run: toggleTool('label') },

  // instant actions on the selection (undo, no preview), except Repair, which previews
  { id: 'part.repair', group: 'part', label: 'Repair', icon: Wrench, commandId: 'parts.repair', keywords: ['fix', 'holes', 'flipped'],
    visible: (c) => editsSelection(c) && c.repairable, run: (c) => void startPreview('parts.repair', { partIds: c.partIds }) },
  { id: 'part.rename', group: 'part', label: 'Rename', icon: Pencil, keys: 'F2', commandId: 'parts.rename',
    visible: (c) => c.partIds.length === 1, run: (c) => startRename(c.partIds[0]) },
  { id: 'part.duplicate', group: 'part', label: 'Duplicate', icon: Copy, keys: 'Mod+D', commandId: 'instances.duplicate', keywords: ['copy'],
    visible: editsSelection, run: () => void run('instances.duplicate') },
  { id: 'part.dropToPlate', group: 'part', label: 'Drop to plate', icon: ArrowDownToLine, commandId: 'instances.dropToFloor', keywords: ['floor', 'down'],
    visible: editsSelection, disabled: lockedReason('move'), run: (c) => void runOnUnlocked(c, 'instances.dropToFloor') },
  // rotate by intent: a face down, or a quarter turn about a world axis through the copy's centre (bottom stays)
  { id: 'part.layFlat', group: 'part', label: (c) => (c.menuFace ? 'Lay flat on this face' : 'Lay flat'), icon: ArrowDownToDot, commandId: 'instances.layFlat',
    keywords: ['face down', 'place on face', 'orient', 'rotate'], visible: editsSelection, disabled: lockedReason('turn'), pressed: (c) => c.facePick,
    run: (c) => { if (c.menuFace) void layFlatOn(c.menuFace); else if (c.facePick) stopFacePick(); else startFacePick(); } },
  ...(['x', 'y', 'z'] as const).map((axis): Action => ({
    id: `part.turn${axis.toUpperCase()}`, group: 'part', label: `Turn 90° about ${axis.toUpperCase()}`, icon: RotateCw, commandId: 'instances.turn',
    keywords: ['rotate', 'quarter', 'orient', axis], visible: editsSelection, disabled: lockedReason('turn'), run: (c) => void runOnUnlocked(c, 'instances.turn', { axis, degrees: 90 }),
  })),
  { id: 'part.lock', group: 'part', label: (c) => `${c.allLocked ? 'Unlock' : 'Lock'}${copyScope(c)}`, icon: (c: ActionContext) => (c.allLocked ? Lock : LockOpen), keys: 'L', commandId: 'instances.setLocked', keywords: ['pin', 'fix in place'],
    visible: editsSelection, pressed: (c) => c.allLocked, run: (c) => void run('instances.setLocked', { ids: c.ids, locked: !c.allLocked }) },
  { id: 'part.remove', group: 'part', label: (c) => (allOfOnePart(c) ? 'Remove part' : `Remove${copyScope(c)}`), icon: Trash2, keys: 'Delete', commandId: 'instances.delete', keywords: ['delete'],
    visible: editsSelection, disabled: lockedReason('remove'), run: (c) => void runOnUnlocked(c, 'instances.delete') },

  // a copy belongs to its part: step up from some copies to all of them (also Esc, src/app/shortcuts.ts)
  { id: 'select.allCopies', group: 'part', label: 'Select all copies', icon: CopyCheck, keywords: ['instances', 'part', 'select'],
    visible: (c) => isPartial(selectionScope(c.build, c.ids)), run: (c) => selectAllCopies(c.partIds) },

  // looking
  // showing and hiding copies is a view state (no undo, no effect on checks or export), as in Blender's outliner
  { id: 'view.hide', group: 'view', label: 'Hide', icon: EyeOff, keys: 'H', keywords: ['visibility', 'invisible'],
    visible: needsSelection, run: (c) => hide(c.ids) },
  { id: 'view.isolate', group: 'view', label: 'Isolate', icon: Focus, keys: 'Shift+H', keywords: ['hide others', 'show only', 'solo', 'focus'],
    visible: (c) => needsSelection(c) && Object.keys(c.build.instances).length - c.hidden > c.ids.length, run: (c) => isolate(c.ids) },
  { id: 'view.showAll', group: 'view', label: 'Show all', icon: Eye, keys: 'Alt+H', keywords: ['unhide', 'reveal', 'visibility'],
    visible: (c) => c.hidden > 0, run: () => showAll() },
  { id: 'view.frame', group: 'view', label: 'Frame', detail: (c) => (c.ids.length ? 'selection' : 'all parts'), icon: Scan, keys: 'F', keywords: ['zoom', 'fit'],
    visible: (c) => c.hasParts, run: frameSelection },
  // one build layer from above, filled (Section view in Slice on Z with a thin slab + Top view)
  { id: 'view.layer', group: 'view', label: 'Layer view', icon: Layers2, keywords: ['slice', 'layer', 'section', 'cross-section', 'slicer'],
    visible: (c) => c.hasParts, pressed: () => isLayerView(sectionStore.getState()), run: () => {
      const b = activeInteraction?.allBox();
      layerView(b && !b.isEmpty() ? (b.min.z + b.max.z) / 2 : 0);
      activeViewport?.view('top');
    } },
  { id: 'view.iso', group: 'view', label: 'Home view', icon: House, keys: '0', keywords: ['camera', 'iso', 'isometric', 'reset'], visible: (c) => c.hasParts, run: goView('iso') },
  { id: 'view.top', group: 'view', label: 'Top view', icon: 'viewTop', keys: '7', keywords: ['camera'], visible: (c) => c.hasParts, run: goView('top') },
  { id: 'view.front', group: 'view', label: 'Front view', icon: 'viewFront', keys: '1', keywords: ['camera'], visible: (c) => c.hasParts, run: goView('front') },
  { id: 'view.right', group: 'view', label: 'Right view', icon: 'viewRight', keys: '3', keywords: ['camera'], visible: (c) => c.hasParts, run: goView('right') },
  { id: 'view.bottom', group: 'view', label: 'Bottom view', icon: 'viewTop', keywords: ['camera', 'underside'], visible: (c) => c.hasParts, run: goView('bottom') },
  { id: 'view.back', group: 'view', label: 'Back view', icon: 'viewFront', keywords: ['camera', 'rear'], visible: (c) => c.hasParts, run: goView('back') },
  { id: 'view.left', group: 'view', label: 'Left view', icon: 'viewRight', keywords: ['camera'], visible: (c) => c.hasParts, run: goView('left') },

  // the build file
  { id: 'files.add', group: 'add', label: 'Import files…', icon: FileUp, keys: 'Mod+O', keywords: ['add', 'open', 'import', 'stl', '3mf', 'step', 'zip'], run: () => openFiles(),
    explore: { group: 'inspect', hint: 'Add your own parts' } },
  { id: 'samples.addBuild', group: 'add', label: 'Add sample build', icon: Gift, keywords: ['example', 'demo', 'christmas', 'start'], run: () => void addSampleBuild(),
    explore: { group: 'inspect', hint: 'Try the whole flow on ready parts' } },
  { id: 'samples.browse', group: 'add', label: 'Browse sample parts…', icon: LayoutGrid, keywords: ['example', 'gallery', 'broken', 'repair', 'issues'], run: () => openAddMenu('samples') },
  { id: 'build.new', group: 'file', label: 'New build', icon: FilePlus, commandId: 'build.new', disabled: (c) => (Object.keys(c.build.parts).length ? undefined : 'the build is already empty'), run: () => void run('build.new') },
  { id: 'build.open', group: 'file', label: 'Open build…', icon: FolderOpen, keywords: ['load', 'project'], run: () => void pickProject() },
  { id: 'build.save', group: 'file', label: 'Save', icon: Save, keys: 'Mod+S', keywords: ['project', 'download', 'keep'], run: () => void saveBuild() },
  { id: 'build.saveAs', group: 'file', label: 'Save as…', icon: SaveAll, keywords: ['copy', 'project'], run: () => void saveBuild({ as: true }) },
  // the app itself (Settings menu footer, palette)
  { id: 'app.update', group: 'app', label: 'New version: reload', icon: RefreshCw, keywords: ['update', 'upgrade', 'refresh', 'version'],
    visible: () => updateStore.getState().available, run: () => setUpdateOpen(true) },
  { id: 'app.install', group: 'app', label: 'Install Buildroom', icon: MonitorDown, keywords: ['install', 'app', 'desktop', 'dock', 'pwa', 'offline'],
    visible: () => installWay() !== null, run: () => void install() },
  { id: 'app.keepBuilds', group: 'app', label: 'Keep builds in this browser', icon: HardDrive, keywords: ['storage', 'persist', 'evict', 'autosave'],
    visible: () => offerPersist(), run: () => void keepInBrowser() },
  { id: 'app.history', group: 'app', label: 'History', icon: History, keys: HISTORY_KEYS, keywords: ['undo', 'redo', 'steps', 'go back', 'revert'],
    disabled: () => (scene.getState().historyLabels.length ? undefined : 'nothing has been done yet'), run: () => setHistoryOpen(true) },
  { id: 'app.shortcuts', group: 'app', label: 'Keyboard shortcuts', icon: Keyboard, keys: '?', keywords: ['keys', 'hotkeys', 'help', 'cheat sheet'], run: () => openPalette('keys') },
  { id: 'app.about', group: 'app', label: 'About Buildroom', icon: Info, keywords: ['version', 'licence', 'license', 'credits', 'open source'], run: () => setAboutOpen(true) },
  { id: 'build.export', group: 'file', label: 'Export build', icon: 'export', keywords: ['download', '3mf', 'job summary'], visible: (c) => c.hasParts, run: () => setStage('export') },
];

const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));
export const allActions = (): readonly Action[] => ACTIONS;
export const actionsIn = (group: ActionGroup): readonly Action[] => ACTIONS.filter((a) => a.group === group);
export const getAction = (id: string): Action => {
  const a = BY_ID.get(id);
  if (!a) throw new Error(`Unknown action ${id}`);
  return a;
};
/** Command ids that an action wraps: the palette lists the action, not the bare command. */
export const wrappedCommandIds = (): Set<string> => new Set(ACTIONS.flatMap((a) => (a.commandId ? [a.commandId] : [])));

// ---------------------------------------------------------------- reading and running

export interface ActionState {
  id: string;
  label: string;
  detail?: string;
  keys?: string;
  visible: boolean;
  /** visible and not disabled */
  ok: boolean;
  reason?: string;
  pressed?: boolean;
}

export function actionState(id: string, c: ActionContext = actionContext()): ActionState {
  const a = getAction(id);
  const visible = a.visible ? a.visible(c) : true;
  const reason = visible ? a.disabled?.(c) : 'not available here';
  return { id, label: labelOf(a, c), detail: a.detail?.(c), keys: a.keys, visible, ok: visible && !reason, reason, pressed: a.pressed?.(c) };
}

/** Runs an action if it applies now; returns whether it ran. */
export function runAction(id: string, c: ActionContext = actionContext()): boolean {
  const st = actionState(id, c);
  if (!st.ok) return false;
  void getAction(id).run(c);
  return true;
}

export const labelOf = (a: Action, c: ActionContext): string => (typeof a.label === 'function' ? a.label(c) : a.label);

/** The action's icon as an element. */
export function actionIcon(a: Action, c: ActionContext): React.ReactNode {
  if (typeof a.icon === 'string') return React.createElement(Icon, { name: a.icon });
  // lucide icons are forwardRef objects; a plain function picks the icon from the context (Lock / Unlock)
  const I = typeof a.icon === 'function' ? (a.icon as (c: ActionContext) => LucideIcon)(c) : a.icon;
  return React.createElement(I);
}

// ---------------------------------------------------------------- keys

/** 'Mod+Shift+D' against a key event. */
export function matchesKeys(keys: string, e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'> & { code?: string }): boolean {
  const parts = keys.split('+');
  const key = parts.pop()!.toLowerCase();
  const mod = parts.includes('Mod'), shift = parts.includes('Shift'), alt = parts.includes('Alt');
  if ((e.ctrlKey || e.metaKey) !== mod || e.altKey !== alt) return false;
  // Shift only matters when named or for letters (Shift+1 types '!', so digits are matched by key alone)
  if (shift !== e.shiftKey && /^[a-z]$/.test(key)) return false;
  const k = e.key.toLowerCase();
  // Alt+letter types another character on a Mac (Alt+H = '˙'): match letters by their physical key there
  if (alt && /^[a-z]$/.test(key) && e.code === `Key${key.toUpperCase()}`) return true;
  // digits by physical key too: on AZERTY the digit row types & é " ' … without Shift (the rail's Alt+n does the same)
  if (/^[0-9]$/.test(key) && (e.code === `Digit${key}` || e.code === `Numpad${key}`)) return true;
  return k === key || (key === 'delete' && k === 'backspace');
}

/** The action a key event triggers, if one applies now. */
export function actionForKey(e: KeyboardEvent, c: ActionContext = actionContext()): Action | undefined {
  for (const a of ACTIONS) if (a.keys && matchesKeys(a.keys, e) && actionState(a.id, c).ok) return a;
  return undefined;
}

/** Ids for the right-click menu, in order. */
/** The right-click menu in two groups: what acts on the selected copies, then what changes their part's shape (every copy). */
export const MENU_COPY_ACTIONS = ['view.frame', 'view.hide', 'view.isolate', 'view.showAll', 'part.duplicate', 'part.dropToPlate', 'part.layFlat', 'part.lock', 'tool.label', 'part.remove'];
export const MENU_PART_ACTIONS = ['part.rename', 'select.allCopies', 'tool.scale', 'tool.cut', 'part.repair'];
export const MENU_ACTIONS = [...MENU_COPY_ACTIONS, ...MENU_PART_ACTIONS];
/** Ids for the part card's action row. */
export const CARD_ACTIONS = ['part.repair', 'part.duplicate', 'part.lock', 'part.remove'];

/** " copy", " 3 copies" when the selection is some of one part's copies or spans parts; "" for a whole part. */
function copyScope(c: ActionContext): string {
  const sc = selectionScope(c.build, c.ids);
  if (sc.kind === 'part' && (sc.selected === sc.total)) return '';
  return c.ids.length === 1 ? ' copy' : ` ${c.ids.length} copies`;
}
/** Every copy of one part with more than one copy is selected: removing them removes the part. */
const allOfOnePart = (c: ActionContext) => { const sc = selectionScope(c.build, c.ids); return sc.kind === 'part' && sc.total > 1 && sc.selected === sc.total; };
/** Select every copy of these parts. */
export const selectAllCopies = (partIds: Id[]) => { const b = scene.getState().build; select(partIds.flatMap((p) => copiesOf(b, p))); };

/** Select every copy (Mod+A) and clear (Esc) stay in shortcuts.ts: they have no button. */
export const selectAll = () => select(Object.keys(scene.getState().build.instances));
