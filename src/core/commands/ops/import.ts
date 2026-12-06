import type { Command, Id, Instance, Part } from '../../model/types';
import { settings } from '../../settings';
import { MM_PER_IN } from '../../units';
import { scaleMesh } from './scale';
import { edit, newId, translation } from '../../model/build';
import { abortable } from '../abortable';
import { registerCommand } from '../registry';
import { importFile } from '../../../geometry/client';
import { effectiveVolume } from '../../../machines';
import { instanceBounds, type Box } from '../../model/bounds';
import { placeOnPlate } from '../../model/arrange';
import { TINY_MM } from '../../issues/mesh-issues';
import { count } from '../../model/diff';
import { importOptions } from '../../../io/import-settings';
import type { ImportStep } from '../../../io/import';

export interface ImportParams {
  files: File[];
  /** Copies per file (same order as `files`), for parts the file does not place. Default 1. */
  copies?: number[];
  /** Units for files without units; overrides the setting (built-in samples are always millimetres). */
  unitless?: 'mm' | 'in';
  /** Ignore placements stored in the files and put every copy in a free spot (adding to a build that already has parts). */
  placeFree?: boolean;
  /** Name the build this, but only when it had no parts yet (adding a sample build to an empty build). */
  buildName?: string;
  /** What the history calls this import instead of "Import N parts" ("Add sample build"); the part count follows. */
  what?: string;
  /**
   * Keep every file's parts as new parts. By default a part identical to one already in the build (same name, same
   * mesh bit for bit, same units) joins it as more copies, and a new part whose name is taken gets a number.
   */
  asNew?: boolean;
}
export interface ImportReport { file: string; ok: boolean; message: string }
/** "notes.txt skipped: unsupported file type" / "2 files skipped (notes.txt: …; a.doc: …)": the files an import left out. */
export function skippedText(report: readonly ImportReport[]): string {
  const bad = report.filter((r) => !r.ok);
  if (!bad.length) return '';
  if (bad.length === 1) return `${bad[0].file} skipped: ${bad[0].message}`;
  return `${bad.length} files skipped (${bad.map((r) => `${r.file}: ${r.message}`).join('; ')})`;
}
/** Last import's per-file outcome, for the panel. */
export let lastImportReport: ImportReport[] = [];
/** Copies the last import added to parts that were already in the build (identical shape), for the toast's offer. */
export let lastImportJoined = 0;

/** "Bauble 2", "Bauble 3"…: the first free number after a taken name. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const base = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** The job strip's line for an import step. */
export function stepMessage(st: ImportStep, fileName: string): string {
  const name = st.entry ?? fileName;
  switch (st.kind) {
    case 'archive': return `Opening ${fileName}`;
    case 'cad-reader': return 'Getting the CAD reader (7.6 MB, first time only)';
    case 'shape': return `Checking the shape of ${name}`;
    case 'view': return `Preparing the view of ${name}`;
    default: return `Reading ${name}`;
  }
}

export const importParts: Command<ImportParams> = registerCommand({
  id: 'parts.import',
  palette: 'hidden', // the palette offers "Add parts…", which opens the file dialog
  label: 'Add parts',
  stages: ['inspect', 'place'],
  announce: true,
  describe: (p, before, after) => {
    const parts = Object.keys(after.parts).length - Object.keys(before.parts).length;
    const copies = Object.keys(after.instances).length - Object.keys(before.instances).length;
    const joined = Object.values(after.parts).filter((p) => before.parts[p.id] && before.parts[p.id].quantity !== p.quantity).length;
    if (p.what) return `${p.what} (${count(parts, 'part')})`;
    return joined && !parts ? `Add ${count(copies, 'copy', 'copies')} to ${count(joined, 'part')}`
      : joined ? `Import ${count(parts, 'part')}, add copies to ${count(joined, 'part')}` : `Import ${count(parts, 'part')}`;
  },
  isAvailable: () => true,
  async apply(ctx, { files, copies, unitless, placeFree, buildName, asNew }) {
    const report: ImportReport[] = [];
    const newParts: Part[] = [];
    const newInstances: Instance[] = [];
    const unplaced: Id[] = [];
    /** Copies added to a part that was already in the build, by part id. */
    const joined = new Map<Id, number>();
    const taken = new Set(Object.values(ctx.build.parts).map((p) => p.name));
    let done = 0;
    for (const [fileIndex, file] of files.entries()) {
      if (ctx.signal.aborted) return [];
      ctx.progress(done / files.length, `Reading ${file.name}`);
      try {
        const at = done;
        const r = await abortable(importFile(file, importOptions(), { signal: ctx.signal, onStep: (st) => ctx.progress((at + st.fraction) / files.length, stepMessage(st, file.name)) }), ctx.signal);
        if (!r) return [];
        for (const p of r.parts) {
          // a file without units is read in the units chosen in Settings (the model stays in millimetres)
          const units = p.source?.units ?? r.units;
          const inches = units === 'unknown' && (unitless ?? settings.getState().unitlessFiles) === 'in';
          let { meshId, analysis } = p;
          if (inches) {
            const s = await abortable(scaleMesh(meshId, [MM_PER_IN, MM_PER_IN, MM_PER_IN]), ctx.signal);
            if (!s) { if (ctx.signal.aborted) return []; throw new Error('Could not scale the part from inches'); }
            ({ meshId } = s);
            analysis = s.analysis ?? analysis;
          }
          const placements = placeFree ? [] : p.placements;
          const n = placements.length || Math.max(1, Math.round(copies?.[fileIndex] ?? 1));
          // the same part again (a sample build added twice, a file dropped twice): more copies of it, not a twin
          const twin = asNew ? undefined : Object.values(ctx.build.parts).find((e) => e.name === p.name && e.unitsDetected === units
            && (e.unitsAssumed ?? '') === (units === 'unknown' ? (inches ? 'in' : 'mm') : '') && !!ctx.geometry.sameMesh?.(e.meshId, meshId));
          if (twin) {
            joined.set(twin.id, (joined.get(twin.id) ?? 0) + n);
            for (const m of placements) {
              const t = new Float32Array(m);
              if (inches) for (const k of [12, 13, 14]) t[k] *= MM_PER_IN;
              newInstances.push({ id: newId('inst'), partId: twin.id, transform: t, locked: false });
            }
            if (!placements.length) for (let k = 0; k < n; k++) { const inst: Instance = { id: newId('inst'), partId: twin.id, transform: translation([0, 0, 0]), locked: false }; newInstances.push(inst); unplaced.push(inst.id); }
            continue;
          }
          // a different shape under a name already in the build gets a number, so no two rows read the same
          const name = freeName(p.name, taken);
          taken.add(name);
          const part: Part = { id: newId('part'), name, source: { fileName: p.source?.fileName ?? r.fileName, format: p.source?.format ?? r.format }, unitsDetected: units, meshId, quantity: n,
            analysis, ...(units === 'unknown' ? { unitsAssumed: inches ? 'in' : 'mm' } : {}) };
          newParts.push(part);
          for (const m of placements) {
            const t = new Float32Array(m);
            if (inches) for (const k of [12, 13, 14]) t[k] *= MM_PER_IN; // placement offsets were in file units too
            newInstances.push({ id: newId('inst'), partId: part.id, transform: t, locked: false });
          }
          if (!placements.length) for (let k = 0; k < n; k++) { const inst: Instance = { id: newId('inst'), partId: part.id, transform: translation([0, 0, 0]), locked: false }; newInstances.push(inst); unplaced.push(inst.id); }
        }
        const tris = r.parts.reduce((s, p) => s + p.analysis.triangles, 0);
        report.push({ file: file.name, ok: true, message: `${r.parts.length} part${r.parts.length === 1 ? '' : 's'}, ${tris.toLocaleString()} triangles, ${Math.round(r.ms)} ms${r.warnings.length ? ` · ${r.warnings.join(' ')}` : ''}` });
      } catch (e) {
        // readers often start their message with the file name; the report names the file itself
        const msg = e instanceof Error ? e.message : String(e);
        report.push({ file: file.name, ok: false, message: msg.startsWith(`${file.name}: `) ? msg.slice(file.name.length + 2) : msg });
      }
      ctx.progress(++done / files.length);
    }
    lastImportReport = report;
    lastImportJoined = [...joined.values()].reduce((a, b) => a + b, 0);
    if (!newInstances.length) { if (report.some((r) => !r.ok)) throw new Error(report.filter((r) => !r.ok).map((r) => `${r.file}: ${r.message}`).join('; ')); return []; }

    // Place parts the file did not place: first free spot on the plate.
    const vol = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
    const area: Box = vol.known ? vol.plate : { min: [-200, -200, 0], max: [200, 200, 0] };
    const existing = Object.values(ctx.build.instances).map((i) => instanceBounds(ctx.geometry.info(ctx.build.parts[i.partId]?.meshId), i.transform)).filter((b): b is Box => !!b);
    const partOf = new Map([...newParts, ...[...joined.keys()].map((id) => ctx.build.parts[id])].map((p) => [p.id, p]));
    for (const i of newInstances) if (!unplaced.includes(i.id)) { const b = instanceBounds(ctx.geometry.info(partOf.get(i.partId)!.meshId), i.transform); if (b) existing.push(b); }
    const toPlace = newInstances.filter((i) => unplaced.includes(i.id));
    const infos = toPlace.map((i) => ctx.geometry.info(partOf.get(i.partId)!.meshId)!);
    // A tiny unitless part gets the units warning, whose fix scales it up from inches about its spot:
    // keep room for that size now, so following the app's advice does not push it into its neighbours.
    const footprint = (inst: Instance, b: NonNullable<(typeof infos)[number]>) => {
      const part = partOf.get(inst.partId)!;
      const x = b.bounds.max[0] - b.bounds.min[0], y = b.bounds.max[1] - b.bounds.min[1];
      const ext = Math.max(x, y, b.bounds.max[2] - b.bounds.min[2]);
      const f = part.unitsDetected === 'unknown' && part.unitsAssumed !== 'in' && ext < TINY_MM ? MM_PER_IN : 1;
      return { x: x * f, y: y * f };
    };
    const centres = placeOnPlate(toPlace.map((inst, k) => footprint(inst, infos[k])), area, existing);
    toPlace.forEach((inst, k) => { inst.transform = translation(centres[k]); });

    const wasEmpty = Object.keys(ctx.build.parts).length === 0;
    return edit(ctx.build, (d) => {
      if (buildName && wasEmpty) d.name = buildName;
      for (const p of newParts) d.parts[p.id] = p;
      for (const [id, n] of joined) d.parts[id].quantity += n;
      for (const i of newInstances) d.instances[i.id] = i;
    });
  },
  // One new copy is selected so it can be moved straight away. A batch selects nothing: a selection left over
  // from import would quietly narrow later actions (auto-nest, arrange) to those copies.
  selectAfter: (_ctx, _p, patches) => {
    const added = patches.filter((p) => p.path[0] === 'instances' && p.op === 'add').map((p) => String(p.path[1]));
    return added.length === 1 ? added : [];
  },
});
