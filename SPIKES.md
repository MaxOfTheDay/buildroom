# Spike results — 2026-12-05

Three short spikes to de-risk the stack before M1. Two ran in a cloud workspace (2 vCPU Xeon @ 2.3 GHz, Node 22, single thread). The viewport spike has to run on real hardware.

**Verdict:** stack confirmed for geometry and nesting. The viewport is **pending a measurement on a real GPU** (see §1).

Test data: 10 generated polymer parts (`spikes/geometry/parts.ts`, built with manifold-3d) in quantities that make a 186-instance build. These are synthetic parts, not customer files. Repeat with real files before M2.

---

## 1. Viewport — pending real-GPU measurement

**Question:** does a browser viewport stay smooth with a full build at realistic mesh density?

**Setup:** Three.js `WebGPURenderer` (automatic WebGL 2 fallback, `#webgl` forces it). One `InstancedMesh` per part. The scene is the full-chamber layout from §3: 744 instances, at 2.5M, 10M and 40M triangles (subdivision ×1, ×4, ×16).

**Status:**
- Works end to end in headless Chrome (WebGL 2 fallback, software GPU): page loads, nested build renders, no script errors.
- Frame rates from that run say nothing about real hardware (software rasteriser: ~1–3 fps).
- **To do:** open the published test page or `npm run spike:viewport` + any static server, click *Run benchmark*, paste the copied results below.

**Decision rule:** ≥ 55 fps at 10M triangles on a typical engineering laptop → keep the plain instanced approach for M1. Below that → add LOD and frustum culling per instance batch in M1.

| Machine | Backend | 2.5M | 10M | 40M |
|---|---|---|---|---|
| _(to fill in)_ | | | | |

## 2. Geometry off the main thread — confirmed

**Question:** are mesh repair, analysis and booleans fast enough, and can they run without freezing the UI?

**Correctness (all 12 fixtures, `npm test`):**
- Clean parts: watertight, 1 shell, volumes match manifold-3d.
- `broken_Bracket_holes.stl`: 2 holes found.
- `broken_Housing_flipped.stl`: flipped triangles found, no false holes.
- `Thin_cap.stl`: 0.6 mm wall flagged against a 0.8 mm minimum.
- `Grip.stl`: knife edges where the bore exits are flagged as thin, which is correct.

**Scaling (single thread, ms):**

| Triangles | STL MB | Read STL | Weld | Analyze | Wall thickness | manifold import | Cut | Boolean |
|---|---|---|---|---|---|---|---|---|
| 99k | 5 | 6 | 26 | 32 | 399 | 135 | 124 | 92 |
| 491k | 25 | 43 | 156 | 120 | 2,088 | 774 | 572 | 431 |
| 984k | 49 | 30 | 190 | 111 | 3,565 | 1,107 | 1,101 | 1,028 |
| 1.96M | 98 | 84 | 420 | 226 | 8,768 | 2,297 | 2,243 | 1,676 |

**Findings:**
- **Import and topology analysis are effectively instant:** under 0.5 s for a 1M-triangle part. A first version with `Map`/string keys was 10× slower; the typed-array versions are now in `src/geometry/`.
- **Wall thickness is the slow one:** ~3.6 s per 1M triangles. Run it in a worker pool (split triangles across `navigator.hardwareConcurrency` workers) and show results progressively.
- **manifold-3d cut and boolean take ~1 s per 1M triangles.** Fine in a worker with a progress indicator.
- **Worker test in the browser:**
  - On the main thread, a 517k-triangle analysis + wall thickness froze the UI for the full 2.3–2.8 s.
  - In the worker, the remaining stalls came from software rendering in the headless test, not from the work.
  - Re-check the "longest UI freeze" on the real-GPU run; target < 50 ms.

## 3. 3D nesting — confirmed as a baseline

**Question:** can a browser-side heuristic pack a polymer build in seconds, at useful density?

**Algorithm (`src/nesting/heightmap-nest.ts`):**
- Each orientation of a part becomes a bottom/top profile on an XY voxel grid.
- Parts are dropped largest-first at the position and orientation with the lowest resulting top.
- Spacing comes from dilating the profile.
- 12 axis-aligned orientations.

**Results:** 186 instances, 340 × 340 × 600 mm volume, 3 mm spacing, 10 mm wall margin.

| Variant | Height (mm) | Density | Time |
|---|---|---|---|
| 3 mm voxels, 12 orientations, largest volume first | 117 | 16.0% | 1.0 s |
| … tallest first | 125 | 15.0% | 1.2 s |
| … largest footprint first | 126 | 14.9% | 0.9 s |
| 3 mm voxels, Z rotation only | 128 | 14.6% | 0.5 s |
| 4 mm voxels | 134 | 14.0% | 0.5 s |
| 2 mm voxels, stride 3 | 126 | 14.9% | 2.1 s |
| **Stress: 744 instances (full chamber)** | **495** | **15.1%** | **3.3 s** |

An independent check (1 mm columns sampled from the real transformed meshes) found **0 overlaps and 0 parts outside the volume** in every run.

**Findings:**
- **Fast enough to run live in a worker:** 1 s for a normal build, 3.3 s for a full chamber. No server needed for v1.
- **Orientation freedom gives a 9% lower build.** Largest-volume-first is the best order tried.
- **Finer voxels don't help.** The 2 mm grid isn't better because the candidate stride limits it. Accuracy is not the bottleneck; the strategy is.
- **Limits of the heightmap:**
  - Nothing is placed under overhangs or inside cavities (for example inside `Housing_top`).
  - Spacing is checked as no-overlap, not as a measured minimum distance.
- **Next steps for density:**
  - Full 3D voxel occupancy, so parts can fill under overhangs and cavities
  - Multi-start (different orders, keep the best) running while the user watches
  - A true minimum-distance check in Validate
- **Benchmark against the current tool:** density numbers only mean something next to the tool you use today on the same parts. Do that comparison before setting targets.

---

## Re-running

```
npm install
npm run fixtures          # regenerate test parts (test/fixtures, spikes/viewport/public/parts.json)
npm test                  # analysis + wall-thickness correctness
npm run spike:geometry    # scaling table  -> spikes/geometry/results.json
npm run spike:nesting     # nesting runs   -> spikes/nesting/results.json + viewport layout
npm run spike:viewport    # builds spikes/viewport/dist; serve it and open in a browser
npx tsx spikes/viewport/run-headless.ts   # smoke test in headless Chrome
```
