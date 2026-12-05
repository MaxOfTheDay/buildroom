/**
 * What the command palette offers from the command registry (CLAUDE.md §5: every command is
 * reachable through the palette). Pure: the app adds stages, views, machines and settings.
 */
import type { Command, CommandContext, StageId } from '../model/types';
import { allCommands } from './registry';
import { STAGES } from '../stages/stages';
import { context, run, setStage } from '../model/store';
import { startPreview } from './preview';

export type PaletteMode = 'run' | 'preview' | 'panel';
export interface PaletteCommand {
  id: string;
  label: string;
  /** what choosing it does: run now, open its preview, or open the panel where its parameters live */
  mode: PaletteMode;
  stage: StageId | undefined;
  shortcut?: string;
  available: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const modeOf = (c: Command<any>): PaletteMode | undefined => {
  const m = c.palette ?? (c.preview ? 'preview' : 'run');
  if (m === 'hidden') return undefined;
  if (m === 'preview' && !c.preview) return 'run';
  return m;
};

const stageOrder = (s: StageId | undefined) => (s ? STAGES.findIndex((d) => d.id === s) : STAGES.length);

/**
 * Every command the palette lists, with availability for the current build and selection.
 * Ordered: the current stage's commands first, then in workflow order.
 */
export function paletteCommands(ctx: CommandContext = context(), current?: StageId): PaletteCommand[] {
  const out: PaletteCommand[] = [];
  for (const c of allCommands()) {
    const mode = modeOf(c);
    if (!mode) continue;
    let available = false;
    try { available = c.isAvailable(ctx); } catch { available = false; }
    out.push({ id: c.id, label: c.label, mode, stage: c.stages[0], shortcut: c.shortcut, available });
  }
  const rank = (c: PaletteCommand) => (c.stage === current ? -1 : stageOrder(c.stage));
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Carries out a palette choice. Panel commands open their stage; a panel may need a selection. */
export async function invokeFromPalette(id: string): Promise<void> {
  const entry = paletteCommands().find((c) => c.id === id);
  if (!entry?.available) return;
  if (entry.mode === 'panel') { if (entry.stage) setStage(entry.stage); return; }
  const ctx = context();
  const cmd = allCommands().find((c) => c.id === id)!;
  const params = cmd.defaultParams?.(ctx);
  if (entry.mode === 'preview') {
    if (entry.stage) setStage(entry.stage);
    await startPreview(id, params ?? {});
    return;
  }
  await run(id, params);
}
