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
}
export interface ImportReport { file: string; ok: boolean; message: string }
/** Last import's per-file outcome, for the panel. */
export let lastImportReport: ImportReport[] = [];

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
  describe: (_p, before, after) => `Import ${count(Object.keys(after.parts).length - Object.keys(before.parts).length, 'part')}`,
  isAvailable: () => true,
  async apply(ctx, { files, copies, unitless, placeFree, buildName }) {
    const report: ImportReport[] = [];
    const newParts: Part[] = [];
    const newInstances: Instance[] = [];
    const unplaced: Id[] = [];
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
          const part: Part = { id: newId('part'), name: p.name, source: { fileName: p.source?.fileName ?? r.fileName, format: p.source?.format ?? r.format }, unitsDetected: units, meshId, quantity: n,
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
        report.push({ file: file.name, ok: false, message: e instanceof Error ? e.message : String(e) });
      }
      ctx.progress(++done / files.length);
    }
    lastImportReport = report;
    if (!newInstances.length) { if (report.some((r) => !r.ok)) throw new Error(report.filter((r) => !r.ok).map((r) => `${r.file}: ${r.message}`).join('; ')); return []; }

    // Place parts the file did not place: first free spot on the plate.
    const vol = effectiveVolume(ctx.machine, ctx.build.machineOverrides.buildVolume);
    const area: Box = vol.known ? vol.plate : { min: [-200, -200, 0], max: [200, 200, 0] };
    const existing = Object.values(ctx.build.instances).map((i) => instanceBounds(ctx.geometry.info(ctx.build.parts[i.partId]?.meshId), i.transform)).filter((b): b is Box => !!b);
    const partOf = new Map(newParts.map((p) => [p.id, p]));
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
