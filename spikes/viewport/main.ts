/**
 * Spike 1 (viewport) + spike 2 browser half (geometry off the main thread).
 * WebGPU via three/webgpu, automatic WebGL 2 fallback; add #webgl to force WebGL 2.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { transfer, wrap, type Remote } from 'comlink';
import type { Mesh } from '../../src/geometry/mesh';
import { analyzeMesh } from '../../src/geometry/analysis';
import { wallThickness } from '../../src/geometry/thickness';
import type { GeometryApi } from '../../src/geometry/worker';

interface PartJson { id: string; quantity: number; volume: number; positions: number[]; indices: number[] }
interface NestJson { volume: { x: number; y: number; z: number }; buildHeight: number; density: number; placements: { partId: string; matrix: number[] }[] }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(n));
const COLORS = ['#8fa3c7', '#a7b79a', '#c9a98a', '#a99ac2', '#8fb8b4', '#c7a0a0', '#b7b38f', '#9ab8c9', '#c2a8b8', '#a3b7a3'];

/** Loop subdivision without smoothing: every triangle -> 4, shared midpoints (stays welded). */
function subdivide(m: Mesh): Mesh {
  const V = m.positions.length / 3, T = m.indices.length / 3;
  const pos = new Float32Array((V + T * 3) * 3);
  pos.set(m.positions);
  let next = V;
  const mid = new Map<number, number>();
  const midpoint = (a: number, b: number) => {
    const k = a < b ? a * V + b : b * V + a;
    let id = mid.get(k);
    if (id === undefined) {
      id = next++;
      for (let c = 0; c < 3; c++) pos[id * 3 + c] = (pos[a * 3 + c] + pos[b * 3 + c]) / 2;
      mid.set(k, id);
    }
    return id;
  };
  const ix = new Uint32Array(T * 12);
  for (let t = 0; t < T; t++) {
    const a = m.indices[t * 3], b = m.indices[t * 3 + 1], c = m.indices[t * 3 + 2];
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    ix.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t * 12);
  }
  return { positions: pos.slice(0, next * 3), indices: ix };
}

const toGeometry = (m: Mesh) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.computeVertexNormals();
  return g;
};

async function main() {
  const stage = $('stage');
  const forceWebGL = location.hash === '#webgl';
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.prepend(renderer.domElement);
  await renderer.init();
  const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  let gpu = '';
  try {
    if (backend === 'WebGPU') {
      const adapter = await (navigator as unknown as { gpu: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } }).gpu.requestAdapter();
      const i = adapter?.info;
      gpu = [i?.vendor, i?.architecture, i?.description].filter(Boolean).join(' ');
    } else {
      const gl = document.createElement('canvas').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      gpu = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    }
  } catch { /* adapter info is optional */ }
  const envText = `${backend}${gpu ? ` · ${gpu}` : ''} · ${navigator.hardwareConcurrency} CPU threads`;
  $('env').textContent = `${envText}. ${forceWebGL ? 'Forced WebGL 2 (remove #webgl for WebGPU).' : backend === 'WebGPU' ? 'Add #webgl to the address to compare with WebGL 2.' : 'WebGPU is not available in this browser, so it fell back to WebGL 2.'}`;

  const [parts, nestData] = await Promise.all([
    fetch('./parts.json').then((r) => r.json() as Promise<PartJson[]>),
    fetch('./nest.json').then((r) => r.json() as Promise<NestJson>),
  ]);
  $('nestinfo').textContent = `Nested layout: ${nestData.placements.length} instances, build height ${nestData.buildHeight.toFixed(0)} mm, packing density ${(nestData.density * 100).toFixed(1)}%.`;
  const meshes: Record<string, Mesh[]> = {};
  for (const p of parts) meshes[p.id] = [{ positions: Float32Array.from(p.positions), indices: Uint32Array.from(p.indices) }];
  const level = (id: string, d: number) => {
    const list = meshes[id];
    while (list.length <= d) list.push(subdivide(list[list.length - 1]));
    return list[d];
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0f1216');
  scene.add(new THREE.HemisphereLight('#ffffff', '#30343c', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.position.set(400, 900, 600);
  scene.add(sun);
  const world = new THREE.Group();
  world.rotation.x = -Math.PI / 2; // data is Z-up
  scene.add(world);

  const camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 200, 0);
  camera.position.set(900, 650, 900);

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(stage);
  resize();

  const { x: VX, y: VY, z: VZ } = nestData.volume;
  let content: THREE.Object3D[] = [];
  let triangles = 0, instances = 0;
  const setScene = (density: number, builds: number) => {
    for (const o of content) { world.remove(o); if (o instanceof THREE.InstancedMesh) o.dispose(); }
    content = [];
    triangles = 0; instances = 0;
    const offsets: [number, number][] = [];
    for (let b = 0; b < builds; b++) offsets.push([(b % 2) * (VX + 80), Math.floor(b / 2) * (VY + 80)]);
    const shift = [(Math.min(builds, 2) - 1) * (VX + 80) / 2, (Math.ceil(builds / 2) - 1) * (VY + 80) / 2];
    parts.forEach((p, pi) => {
      const pls = nestData.placements.filter((pl) => pl.partId === p.id);
      const geo = toGeometry(level(p.id, density));
      const mat = new THREE.MeshStandardMaterial({ color: COLORS[pi % COLORS.length], roughness: 0.75, metalness: 0 });
      const im = new THREE.InstancedMesh(geo, mat, pls.length * builds);
      const m = new THREE.Matrix4(), t = new THREE.Matrix4();
      let k = 0;
      for (const [ox, oy] of offsets) for (const pl of pls) {
        m.fromArray(pl.matrix);
        t.makeTranslation(ox - shift[0], oy - shift[1], 0);
        im.setMatrixAt(k++, t.multiply(m));
      }
      im.instanceMatrix.needsUpdate = true;
      world.add(im);
      content.push(im);
      triangles += (geo.index!.count / 3) * pls.length * builds;
      instances += pls.length * builds;
    });
    for (const [ox, oy] of offsets) {
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(VX, VY, VZ)), new THREE.LineBasicMaterial({ color: '#5a6475' }));
      box.position.set(ox - shift[0], oy - shift[1], VZ / 2);
      world.add(box);
      content.push(box);
    }
    $('tris').textContent = fmt(triangles);
    $('inst').textContent = String(instances);
    const reach = 900 + (builds > 1 ? 350 : 0) + (builds > 2 ? 250 : 0);
    camera.position.setLength(reach * 1.6);
  };

  const densitySel = $<HTMLSelectElement>('density'), buildsSel = $<HTMLSelectElement>('builds');
  const apply = () => setScene(+densitySel.value, +buildsSel.value);
  densitySel.addEventListener('change', apply);
  buildsSel.addEventListener('change', apply);
  apply();

  // ---- render loop + frame statistics
  const frames: number[] = [];
  let last = performance.now(), orbit = true, angle = Math.PI / 4;
  let recording: number[] | null = null;
  let maxGap = 0;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    frames.push(dt);
    if (frames.length > 240) frames.shift();
    if (recording) recording.push(dt);
    if (dt > maxGap) maxGap = dt;
    if (orbit) {
      angle += dt * 0.00025;
      const r = Math.hypot(camera.position.x, camera.position.z);
      camera.position.set(Math.cos(angle) * r, camera.position.y, Math.sin(angle) * r);
    }
    controls.update();
    renderer.render(scene, camera);
  });
  renderer.domElement.addEventListener('pointerdown', () => { orbit = false; });
  setInterval(() => {
    if (frames.length < 10) return;
    const s = [...frames].sort((a, b) => a - b);
    $('fps').textContent = (1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)).toFixed(0);
    $('p95').textContent = `${s[Math.floor(s.length * 0.95)].toFixed(1)} ms`;
  }, 500);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // ---- 1. viewport benchmark
  const results: string[] = [];
  $('bench').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('bench');
    btn.disabled = true;
    orbit = true;
    const rows = $('benchrows');
    rows.textContent = '';
    results.length = 0;
    const steps: [number, number][] = [[0, 1], [1, 1], [2, 1]];
    for (const [d, b] of steps) {
      densitySel.value = String(d); buildsSel.value = String(b);
      setScene(d, b);
      await sleep(1200); // warm-up: upload buffers, compile pipelines
      recording = [];
      await sleep(4000);
      const rec = recording; recording = null;
      const s = [...rec].sort((x, y) => x - y);
      const fps = 1000 / (rec.reduce((x, y) => x + y, 0) / rec.length);
      const p95 = s[Math.floor(s.length * 0.95)];
      const tr = document.createElement('tr');
      for (const [i, v] of [`${['×1', '×4', '×16'][d]} · ${b} build${b > 1 ? 's' : ''}`, fmt(triangles), fps.toFixed(0), p95.toFixed(1)].entries()) {
        const td = document.createElement('td');
        td.textContent = v;
        if (i === 2) td.className = fps >= 55 ? 'ok' : fps < 30 ? 'bad' : '';
        tr.append(td);
      }
      rows.append(tr);
      results.push(`${['x1', 'x4', 'x16'][d]}, ${b} build(s), ${triangles} triangles, ${fps.toFixed(1)} fps, p95 ${p95.toFixed(1)} ms`);
    }
    btn.disabled = false;
    $<HTMLButtonElement>('copy').disabled = false;
  });
  $('copy').addEventListener('click', async () => {
    const text = `Buildroom viewport spike — ${envText}\n${results.join('\n')}\n${workerResults.join('\n')}`;
    try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Copy blocked'; }
  });

  // ---- 2. worker test
  const workerResults: string[] = [];
  let api: Remote<GeometryApi> | undefined;
  $('worker').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('worker');
    btn.disabled = true;
    orbit = true;
    api ??= wrap<GeometryApi>(new Worker(new URL('../../src/geometry/worker.ts', import.meta.url), { type: 'module' }));
    const dense = level('Grip', 2);
    const copy = (): Mesh => ({ positions: dense.positions.slice(), indices: dense.indices.slice() });
    const tris = dense.indices.length / 3;
    const rows = $('workerrows');
    rows.textContent = '';
    const addRow = (where: string, ms: number, gap: number) => {
      const tr = document.createElement('tr');
      for (const [i, v] of [where, `${(ms / 1000).toFixed(1)} s`, `${gap.toFixed(0)} ms`].entries()) {
        const td = document.createElement('td');
        td.textContent = v;
        if (i === 2) td.className = gap < 50 ? 'ok' : 'bad';
        tr.append(td);
      }
      rows.append(tr);
      workerResults.push(`${where}: ${fmt(tris)} triangles, work ${ms.toFixed(0)} ms, longest UI freeze ${gap.toFixed(0)} ms`);
    };
    await sleep(500);
    // main thread
    maxGap = 0;
    let t0 = performance.now();
    await new Promise<void>((done) => setTimeout(() => { analyzeMesh(dense); wallThickness(dense, 0.8); done(); }, 0));
    let work = performance.now() - t0;
    await sleep(300);
    addRow(`Main thread (${fmt(tris)} tris)`, work, maxGap);
    await sleep(800);
    // worker
    const m1 = copy(), m2 = copy(); // copies made before timing; buffers are transferred, not cloned
    maxGap = 0;
    t0 = performance.now();
    await api.analyze(transfer(m1, [m1.positions.buffer, m1.indices.buffer]));
    await api.thickness(transfer(m2, [m2.positions.buffer, m2.indices.buffer]), 0.8);
    work = performance.now() - t0;
    await sleep(300);
    addRow(`Worker (${fmt(tris)} tris)`, work, maxGap);
    btn.disabled = false;
    $<HTMLButtonElement>('copy').disabled = false;
  });
}

main().catch((e) => { $('env').textContent = `Could not start: ${e instanceof Error ? e.message : String(e)}`; });
