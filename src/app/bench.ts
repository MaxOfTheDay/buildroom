/**
 * Viewport benchmark, same setup as the spike (SPIKES.md §1): the 744-instance full-chamber
 * layout from the nesting spike, at ×1 / ×4 / ×16 mesh density (2.5M / 10M / 40M triangles),
 * camera orbiting for 4 s per step after 1.2 s warm-up. Run with `?bench`.
 * Each step runs twice: "plain" (full detail, fixed pixel ratio, like the spike) and
 * "M1" (LOD + adaptive pixel ratio, as when the user orbits).
 * A last step, "×1 · 300 parts", draws the same 744 copies and triangles as ×1 but from 300 distinct
 * meshes (about 2.5 copies each, like a service-bureau build), so the cost of many distinct parts
 * (draw calls, one material per part) shows next to the instanced ×1 row (architecture review item 10).
 */
import type { Command, Id, Instance, Part } from '../core/model/types';
import { edit } from '../core/model/build';
import { registerCommand } from '../core/commands/registry';
import { run, scene } from '../core/model/store';
import { geometryWorker, meshes } from '../geometry/client';
import type { Viewport } from '../viewport/viewport';

interface PartJson { id: string; quantity: number; volume: number; positions: number[]; indices: number[] }
interface NestJson { volume: { x: number; y: number; z: number }; placements: { partId: string; matrix: number[] }[] }

export interface BenchRow { step: string; mode: 'plain' | 'M1'; triangles: number; drawn: number; fps: number; p95: number; pixelRatio: number; drawCalls: number }

let data: { parts: PartJson[]; nest: NestJson } | undefined;
const meshIds: Record<number, Record<string, Id>> = {}; // density -> partId -> meshId
/** The distinct-parts scene: clones of each spike part (×1 density), each its own mesh. */
export const DISTINCT = 300;
let distinct: { base: string; meshId: Id }[] | undefined;

export async function prepare(onProgress: (msg: string) => void) {
  data ??= { parts: await (await fetch('./bench/parts.json')).json(), nest: await (await fetch('./bench/nest.json')).json() };
  for (const d of [0, 1, 2]) {
    if (meshIds[d]) continue;
    meshIds[d] = {};
    for (const p of data.parts) {
      onProgress(`Preparing ×${4 ** d} meshes: ${p.id}`);
      const r = await geometryWorker().addBenchMesh(p.id, Float32Array.from(p.positions), Uint32Array.from(p.indices), d);
      meshes.add(r.meshId, r.positions, r.lods, r.bounds);
      meshes.pin(r.meshId); // every density stays ready while another is loaded
      meshIds[d][p.id] = r.meshId;
    }
  }
  if (!distinct) {
    const list: { base: string; meshId: Id }[] = [];
    for (let k = 0; k < DISTINCT; k++) {
      const p = data.parts[k % data.parts.length];
      if (k % 25 === 0) onProgress(`Preparing ${DISTINCT} distinct parts: ${k}`);
      const r = await geometryWorker().addBenchMesh(`${p.id}_${k}`, Float32Array.from(p.positions), Uint32Array.from(p.indices), 0);
      meshes.add(r.meshId, r.positions, r.lods, r.bounds);
      meshes.pin(r.meshId);
      list.push({ base: p.id, meshId: r.meshId });
    }
    distinct = list;
  }
}

/** One copy of a mesh in the middle of the plate (the big-part steps of the interaction benchmark). */
export const benchSingle = (meshId: Id) => run(loadScene, { density: 0, single: meshId });
export const benchScene = (density: number, distinctParts = false) => run(loadScene, { density, distinct: distinctParts });

const loadScene: Command<{ density: number; distinct?: boolean; single?: Id }> = registerCommand({
  id: 'bench.loadScene',
  label: 'Load benchmark scene',
  stages: [],
  isAvailable: () => !!data,
  async apply(ctx, { density, distinct: many, single }) {
    const { parts, nest } = data!;
    return edit(ctx.build, (d) => {
      d.parts = {}; d.instances = {};
      d.machineOverrides.buildVolume = nest.volume;
      if (single) {
        d.parts.bench_big = { id: 'bench_big', name: 'Big part', source: { fileName: 'bench', format: 'stl' }, unitsDetected: 'mm', meshId: single, quantity: 1 };
        d.instances.bench_big_i = { id: 'bench_big_i', partId: 'bench_big', transform: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), locked: false };
        return;
      }
      if (many && distinct) {
        // same placements as ×1; copies of a spike part take its clones in turn
        const clones = new Map<string, Id[]>();
        distinct.forEach((c, k) => {
          const id = `bench_d${k}`;
          d.parts[id] = { id, name: `${c.base} ${k}`, source: { fileName: 'bench', format: 'stl' }, unitsDetected: 'mm', meshId: c.meshId, quantity: 0 };
          clones.set(c.base, [...(clones.get(c.base) ?? []), id]);
        });
        const seen = new Map<string, number>();
        nest.placements.forEach((pl, k) => {
          const list = clones.get(pl.partId)!, n = seen.get(pl.partId) ?? 0;
          seen.set(pl.partId, n + 1);
          const partId = list[n % list.length];
          d.instances[`bench_i${k}`] = { id: `bench_i${k}`, partId, transform: new Float32Array(pl.matrix), locked: false };
          d.parts[partId].quantity++;
        });
        return;
      }
      for (const p of parts) {
        const part: Part = { id: `bench_${p.id}`, name: p.id, source: { fileName: 'bench', format: 'stl' }, unitsDetected: 'mm', meshId: meshIds[density][p.id], quantity: 0 };
        d.parts[part.id] = part;
      }
      nest.placements.forEach((pl, k) => {
        const inst: Instance = { id: `bench_i${k}`, partId: `bench_${pl.partId}`, transform: new Float32Array(pl.matrix), locked: false };
        d.instances[inst.id] = inst;
        d.parts[inst.partId].quantity++;
      });
    });
  },
  selectAfter: () => [],
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runBench(vp: Viewport, onRow: (r: BenchRow) => void, onProgress: (msg: string) => void) {
  await prepare(onProgress);
  // spike camera: Y-up (900, 650, 900) scaled to 1440 mm, target 200 mm up; here Z is up
  const R = 1440 / Math.hypot(900, 650, 900);
  const horiz = Math.hypot(900, 900) * R, height = 650 * R;
  let angle = Math.PI / 4;
  const place = () => { vp.camera.position.set(Math.cos(angle) * horiz, Math.sin(angle) * horiz, height); vp.controls.target.set(0, 0, 200); vp.camera.lookAt(0, 0, 200); };
  const rows: BenchRow[] = [];
  const steps = [{ density: 0 }, { density: 1 }, { density: 2 }, { density: 0, distinct: true }];
  for (const { density, distinct: many } of steps) {
    await run(loadScene, { density, distinct: many });
    const label = many ? `×1 · ${DISTINCT} parts` : `×${4 ** density}`;
    for (const mode of ['plain', 'M1'] as const) {
      onProgress(`${label} · ${mode}`);
      vp.adaptive = mode === 'M1';
      vp.parts.forceLevel = mode === 'plain' ? 0 : undefined;
      vp.setPixelRatio(vp.basePixelRatio);
      if (mode === 'M1') vp.beginInteraction(); // orbiting = interacting
      vp.continuous = true;
      let last = performance.now(), recording: number[] | null = null;
      const off = vp.onStats(() => { const now = performance.now(); const dt = now - last; last = now; recording?.push(dt); angle += dt * 0.00025; place(); });
      place();
      vp.invalidate();
      await sleep(1200);
      recording = [];
      await sleep(4000);
      const rec: number[] = recording;
      recording = null;
      off();
      vp.continuous = false;
      const s = [...rec].sort((a, b) => a - b);
      const row: BenchRow = {
        step: label, mode,
        triangles: Object.values(scene.getState().build.instances).reduce((n, i) => n + (meshes.info(scene.getState().build.parts[i.partId].meshId)?.triangles ?? 0), 0),
        drawn: vp.stats.triangles,
        fps: 1000 / (rec.reduce((a, b) => a + b, 0) / Math.max(1, rec.length)),
        p95: s[Math.floor(s.length * 0.95)] ?? 0,
        pixelRatio: vp.stats.pixelRatio,
        drawCalls: vp.renderer.info.render.drawCalls,
      };
      rows.push(row);
      onRow(row);
      vp.endInteraction();
      await sleep(300);
    }
  }
  vp.adaptive = true;
  vp.parts.forceLevel = undefined;
  return rows;
}
