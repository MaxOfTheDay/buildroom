import * as THREE from 'three/webgpu';

const out = document.getElementById('out') ?? Object.assign(document.body.appendChild(document.createElement('pre')), { id: 'out' });
const log = (s: string) => { out.textContent += s + '\n'; };

async function main() {
  const o0 = (window as unknown as { __spike?: { w?: number; h?: number } }).__spike ?? {};
  const W = o0.w ?? 1920, H = o0.h ?? 1080;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.style.width = '480px'; canvas.style.height = '270px';
  document.body.appendChild(canvas);
  const opts = (window as unknown as { __spike?: { aa?: boolean; w?: number; h?: number } }).__spike ?? {};
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: opts.aa ?? true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  await renderer.init();
  const be = renderer.backend as unknown as { isWebGPUBackend?: boolean; device?: GPUDevice };
  log(`size ${W}×${H} · MSAA ${opts.aa ?? true}`);
  log(`backend: ${be.isWebGPUBackend ? 'WebGPU' : 'WebGL2'} · ${(be.device as unknown as { adapterInfo?: GPUAdapterInfo })?.adapterInfo?.description ?? ''} ${(be.device as unknown as { adapterInfo?: GPUAdapterInfo })?.adapterInfo?.architecture ?? ''}`);
  const done = () => (be.device ? be.device.queue.onSubmittedWorkDone() : new Promise((r) => requestAnimationFrame(() => r(undefined))));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1b1f27');
  scene.add(new THREE.HemisphereLight('#ffffff', '#444444', 2));
  const dl = new THREE.DirectionalLight('#ffffff', 1.5); dl.position.set(1, 2, 3); scene.add(dl);
  const camera = new THREE.PerspectiveCamera(35, W / H, 1, 5000);
  camera.position.set(700, -900, 650); camera.up.set(0, 0, 1); camera.lookAt(0, 0, 150);

  // 300 distinct parts (~1000 triangles each, like ?bench), 744 copies, some parts with 2 detail levels drawn
  const PARTS = 300, COPIES = 744;
  const geoms: THREE.BufferGeometry[] = [];
  for (let p = 0; p < PARTS; p++) {
    const k = p % 3;
    const g = k === 0 ? new THREE.TorusGeometry(8 + (p % 7), 3, 12, 20 + (p % 5)) : k === 1 ? new THREE.SphereGeometry(9 + (p % 5), 22 + (p % 4), 12) : new THREE.CylinderGeometry(6, 9, 20 + (p % 9), 24, 10);
    g.deleteAttribute('uv');
    geoms.push(g);
  }
  const mats: THREE.Matrix4[] = [];
  const owner: number[] = [];
  for (let i = 0; i < COPIES; i++) {
    const x = (i % 28) * 22 - 300, y = Math.floor(i / 28) % 28 * 22 - 300, z = Math.floor(i / 784) * 40 + 15;
    mats.push(new THREE.Matrix4().makeRotationZ(i * 0.7).setPosition(x, y, z));
    owner.push(i % PARTS);
  }
  const material = new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 0.7, flatShading: true });
  const colour = new THREE.Color('#9aa4b5');

  const measure = async (label: string, n = 40) => {
    for (let i = 0; i < 5; i++) { renderer.render(scene, camera); await done(); }
    const cpu: number[] = [], tot: number[] = [];
    for (let i = 0; i < n; i++) {
      camera.position.applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.01); camera.lookAt(0, 0, 150);
      await done();
      const t0 = performance.now();
      renderer.render(scene, camera);
      cpu.push(performance.now() - t0);
      await done();
      tot.push(performance.now() - t0);
    }
    const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
    const p95 = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * 0.95)]; };
    log(`${label}: CPU ${med(cpu).toFixed(1)} ms · CPU+GPU ${med(tot).toFixed(1)} ms (p95 ${p95(tot).toFixed(1)})`);
  };

  // A: one InstancedMesh per part (and a second level for every other part), as the app draws now
  const groupA = new THREE.Group();
  const perPart: number[][] = Array.from({ length: PARTS }, () => []);
  owner.forEach((p, i) => perPart[p].push(i));
  for (let p = 0; p < PARTS; p++) {
    const ids = perPart[p];
    const split = p % 4 === 0 && ids.length > 1 ? [ids.slice(0, 1), ids.slice(1)] : [ids];
    for (const part of split) {
      const m = new THREE.InstancedMesh(geoms[p], material, part.length);
      part.forEach((id, k) => { m.setMatrixAt(k, mats[id]); m.setColorAt(k, colour); });
      m.frustumCulled = false;
      groupA.add(m);
    }
  }
  scene.add(groupA);
  log(`A objects: ${groupA.children.length}`);
  await measure('A: InstancedMesh per part and level');

  // B: one BatchedMesh holding every part's geometry, one instance per copy
  scene.remove(groupA);
  let verts = 0, idx = 0;
  for (const g of geoms) { verts += g.getAttribute('position').count; idx += g.index!.count; }
  const batch = new THREE.BatchedMesh(COPIES, verts, idx, material);
  const gid = geoms.map((g) => batch.addGeometry(g));
  for (let i = 0; i < COPIES; i++) { const iid = batch.addInstance(gid[owner[i]]); batch.setMatrixAt(iid, mats[i]); batch.setColorAt(iid, colour); }
  batch.frustumCulled = false;
  batch.perObjectFrustumCulled = false;
  batch.sortObjects = false;
  scene.add(batch);
  await measure('B: one BatchedMesh');

  // C: nothing but the empty scene (fixed cost per frame)
  scene.remove(batch);
  await measure('C: empty scene');
  log('done');
}
main().catch((e) => log('error: ' + (e?.stack ?? e)));
