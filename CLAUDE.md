# Buildroom: architecture and working rules

Buildroom is a browser-native build preparation app for industrial additive manufacturing (AM).
Version 1 covers polymer powder bed fusion (SLS, MJF): import → inspect → place → validate → export a 3MF build.
The architecture must accept metal PBF, supports and machine-native export later **without changes to the core**.

The product wedge is **UX**: a workflow-first, non-blocking, preview-before-commit experience.
Individual geometry operations are replaceable; the shell, scene model and command system are the product.

---

## 1. Non-negotiables

1. **Never block the main thread.** Any geometry work that may exceed ~16 ms runs in a Web Worker. Anything over 200 ms shows progress and can be cancelled.
2. **Every change is a command.** No component mutates the scene model directly. Commands give preview, apply and undo.
3. **Preview before commit.** Operations with parameters (scale, cut, label, nest, repair) show a live preview. Apply or cancel.
4. **Technology-agnostic core.** Nothing in `core/`, `viewport/` or `app/` may reference SLS, MJF, metal or a specific machine. Technology-specific logic lives in `tech/<module>/`. Machine data lives in `machines/`.
5. **Units are millimetres internally.** Z is up (build direction). Right-handed coordinates. The machine profile defines the build volume origin.
6. **Issues are located.** Every analysis issue carries a location (instance + triangle set or point), not only a count.
7. **Licences:** permissive dependencies only (MIT, Apache-2.0, BSD, LGPL via dynamic/WASM linking). No GPL. Log each geometry dependency in §11.

## 2. Tech stack

| Concern | Choice | Notes |
|---|---|---|
| Build / language | Vite + TypeScript (strict) | No `any` in core types |
| UI chrome | React + shadcn/ui (Radix UI primitives, Tailwind v4) + design tokens (CSS variables) | React for panels only, not the viewport. IBM Carbon as the reference for dense panels, numeric input, issue states. Rules: `docs/design-system.md` |
| Command palette | `cmdk` | Every command is registered and searchable |
| Viewport | Three.js, imperative (not React Three Fiber) | `WebGPURenderer` with WebGL2 fallback; `InstancedMesh` for instances; render on demand; per-part LOD |
| Mesh simplification (LOD) | `meshoptimizer` (MIT, WASM) | LOD levels built in the geometry worker |
| Spatial queries | `three-mesh-bvh` | Picking, raycast wall thickness, collision, distances |
| Worker RPC | `comlink` | Transfer `ArrayBuffer`s, never copy meshes |
| Robust booleans / cut | `manifold-3d` (WASM) | Requires manifold input → repair first |
| Mesh analysis / repair | Own typed-array implementation in `geometry/` | No `Map`/string keys in hot paths (10× slower, measured). Replaceable later by a commercial kernel |
| 3MF | `fflate` (zip) + own XML read/write | Core 3MF spec + production extension where needed |
| Mesh import | Own parsers in the worker: STL, OBJ, PLY, OFF, AMF, glTF/GLB, Collada, X3D, VRML, 3DS; zip/gzip via `fflate` | One registry (`src/io/formats.ts`) |
| CAD import | `occt-import-js` (Open CASCADE, LGPL-2.1, WASM): STEP, IGES, BREP | Lazy-loaded on the first CAD file |
| State | Zustand (UI state) + scene store with Immer patches (history) | |
| Tests | Vitest (unit, geometry), Playwright (flows) | `playwright-core` + system Chrome for headless checks |
| Lint | oxlint (TS, React, jsx-a11y + own design-system rules in `scripts/lint/plugin.mjs`) + Stylelint | `npm run lint`; existing problems baselined in `scripts/lint/baseline.json`, new ones fail CI |

## 3. Repository layout

```
src/
  app/            shell: layout, stage rail, context panel, issues tray, routing
  ui/             design system: tokens.css (values, dark + light), theme.css (Tailwind/shadcn mapping),
                  components/ (shadcn + NumberField + severity + IconButton/Toolbar + dropdown/context menus), Gallery.tsx (?ui)
  viewport/       Three.js scene, camera, gizmo, picking, overlays (heatmaps, issues)
  core/
    model/        scene model types + store
    commands/     command registry, history (undo/redo), preview handling
    issues/       issue model, aggregation, severity
    stages/       stage definitions and gating
  geometry/       worker entry + algorithms: analysis, repair, cut, label, scale, thickness
  nesting/        3D nesting (worker)
  io/
    formats.ts    the supported file types (main-thread safe: accept list, messages)
    importers/    one reader per format (stl, 3mf, obj, ply, off, amf, gltf, dae, x3d/vrml, 3ds, cad) + common.ts
    writers/      3mf model XML (streamed) + zip package
    adapters/     output adapters: 3mf-build, job-summary (machine-native later)
  tech/
    polymer-pbf/  v1 technology module
    metal-pbf/    stub only: proves the interface, not wired into the UI
  machines/
    schema.ts     machine + material profile schema (zod)
    profiles/     one JSON file per machine
public/samples/   built-in sample parts + manifest.json (generated: npm run samples)
scripts/          make-samples.ts (+ samples/shapes.ts), smoke.ts (+ smoke/ steps)
docs/             design-system.md (tokens, components, usage rules), glossary.md (one name per thing; test/glossary.test.ts)
spikes/           de-risking spikes (geometry, nesting, viewport); results in SPIKES.md
test/
  fixtures/       test meshes, including broken ones (generated: npm run fixtures)
```

**Status (2026-12-05):** spikes done (see `SPIKES.md`). M1 Foundation, M2 Inspect, M3 Place, M4 Validate + export, M5 Polish, the machine profiles and the sample library are merged into `main` and deployed to GitHub Pages (https://maxoftheday.github.io/buildroom/, `.github/workflows/pages.yml`); real-hardware benchmark pending. M5 Polish merged (PR #9).
- App shell (`npm run dev`): top bar, stage rail, parts column, viewport area, context panel, issues tray (`src/app/`, tokens in `src/ui/tokens.css`). Parts column (`src/app/PartsColumn.tsx`, every stage, hideable, resizable by its right edge (remembered, double-click resets)): fixed status column (a `SeverityMark`: hover names the part's worst issue, click selects the part and shows it), name (long names keep their end, full name in a tooltip only when cut off), ×copies only above 1, lock; click selects the part's copies (Shift/Ctrl adds); nothing appears on hover (copies are set on the part card); double-click or F2 renames inline (`parts.rename`, `src/app/RenameField.tsx`, also ✎ on the part card and Rename in the menu); right-click opens the same menu as on a part in the viewport (`ActionMenu` in `src/app/PartMenu.tsx`); files dropped anywhere in the window are added (`src/app/drop.ts`); "Add" opens files (`openFiles`, also Ctrl+O and the palette) or samples. There is no Import stage: the polymer rail is Inspect, Place, Validate, Export (Machine only while the volume is unknown), and a new build opens in Inspect. Context panel (`src/app/ContextPanel.tsx`) shows only the build at the current stage (header with stage, status from the release checks and Continue · body with the stage's sections); it never changes with the selection. The selected part lives under the parts list: `src/app/PartInspector.tsx` (part card, the part's Checks, Transform while Move or Rotate is on; or, once a tool is picked, that tool: back, "Part › Tool", settings); its top edge is a `PaneHandle` (pane `partInspector`) that shares the column's height with the list; picking a tool or Move/Rotate brings a hidden parts column back. The part strip at the viewport's left edge holds modes only (`src/app/PartStrip.tsx`): Select (V, default: no gizmo) / Move (W) / Rotate (E), and with a selection the part tools that open in the part inspector: Scale part (R), Cut (C), Label (T) in Inspect and Place; tools that don't apply are hidden. Every button, menu item, palette entry and key for these comes from the action registry `src/app/actions.ts` (`ActionButton` in `PartStrip.tsx`, `MENU_ACTIONS`, `CARD_ACTIONS`; keys bound in `shortcuts.ts`; `runAction(id)` / `actionState(id)` for other callers). Instant actions (Repair… when repairable, Duplicate, Lock, Remove) sit on the part card (`PartActions`) and in the right-click menu. Part tools open through `src/app/drawer.ts` (`openTool`/`closeTool`, also the edit mode `setEditMode`; the tool closes with the selection or the stage, Esc goes back); the tool header reads "Part › Tool". With a selection and no tool, the part inspector shows the part card (`PartCard` in `PartInspector.tsx`: name with ✎, size, facts behind ⓘ, File units field (mm / cm / inch, only for files without units: `parts.setUnits` in `src/core/commands/ops/units.ts` rescales the part once from what was read to the choice, never compounding, undoable, saved as `Part.unitsRead`; the tray fix and the next step focus it via `askFileUnits()`), Copies field next to the size (`PartCopies.tsx`, one part), actions), then the part's issues, then Transform while Move or Rotate is on. History is a menu behind the undo buttons (`goToHistory`); entries are named by `Command.describe` ("Knob × 1 → 4") and quick repeats with the same `mergeKey` merge into one. Commands with `announce` (or over 1 s) set `result` in the store: `src/app/ResultToast.tsx` shows it with Undo (`undoResult`) and the viewport tints the changed copies briefly (`src/core/model/diff.ts`). The top bar holds what you build on the left (logo mark, editable build name (`build.rename`, used for export file names) with a dot while unsaved, machine name; its volume is in the tooltip and on the plate) and what you can do on the right (undo, redo, history (clock), search icon (Ctrl+K), Settings, Export (primary only when pre-flight is green)). Build metrics sit in the viewport's bottom-right corner in Place and the review stages (`BuildMetrics`, opens Place's Build detail). Panel copy is labels, numbers and buttons; explanations go in a `Hint` (ⓘ tooltip, `src/ui/components/hint.tsx`). The rail marks every stage with SeverityCount, a check or a count. The viewport controls sit in three clusters (`src/app/ViewportHost.tsx`): the part strip at the left edge in edit stages, view options top right: Display ▾ (Solid, Wireframe, X-ray) and Colour by ▾ (Plain, Issues, Wall thickness, Height) from the view-mode registry `src/viewport/view-modes.ts` (`DRAW_STYLES`, `COLOUR_SOURCES`; store fields `draw`/`colour` in `src/core/issues/store.ts`; menus and legend in `src/app/ViewMenus.tsx`; a new mode registers a colour source with its `render` kind), then Section, camera (Frame, Iso) bottom right next to the view cube; Machine, Validate and Export are review stages (`EDIT_STAGES` in `src/core/stages/stages.ts`): no gizmo, tools or drawer there. Section view (`S`, icon after the view modes): `src/app/section.ts` (store), `src/app/SectionView.tsx` (strip with X/Y/Z chips each on/off and a flip arrow, Cut away / Slice, slab thickness; draggable plane handles with editable position tags), `src/viewport/section.ts` (planes → clip spec, translucent plane quads). Parts sit in a `THREE.ClippingGroup` (`PartLayer.setSection`); cut faces are filled by back-face cap twins of each instanced mesh (`colors.cap`); picking ignores clipped-away hits. Cut away with several axes removes the corner where they meet; Slice keeps one axis. View-only: no command, no undo. Out of volume: the part material (`outsideMaterial()` in `src/viewport/parts.ts`, TSL node material) hatches every surface point outside the build volume in the error colour (box, or cylinder by radius; `setShaderVolume` from `Viewport.setVolume`) and tints the whole copy slightly; the parts column flags the part. Viewport colours: `src/viewport/colors.ts` (neutral parts, hue only for state). Camera: `Viewport.view()` (iso and the six faces; keys 0/7/1/3 for iso/top/front/right, palette for all, view cube `src/app/ViewCube.tsx` over `src/ui/components/view-cube.tsx`: CSS 3D cube turned by the camera, a face click picks that view, a drag on it turns the camera); framing is exact for the box's corners with a 6% margin (`fitDistance`), the wheel zooms toward the pointer, double-click on a copy selects and frames it (on empty space frames every copy); front = −Y (marked on the plate) until profiles name the door side; the first import frames the plate. The canvas takes focus (arrows turn, +/− zoom); `src/app/StatusLine.tsx` says what is hovered/selected plus at most one gesture hint (no key lists: keys live in tooltips, menus and the palette), and is the one place that shows running background checks (`useActivity`). Right-click without dragging opens `src/app/PartMenu.tsx`; locked copies get a badge (`LockBadges.tsx`). Docked panes (parts column, context panel, issues tray) size through one `Pane` (`src/app/Pane.tsx`: `usePane` + `PaneHandle`, remembered per pane, size never follows content); the viewport crops instead of rescaling when a pane changes (`src/viewport/lens.ts`, re-framed only by explicit framing). Alt+1…n go to the rail stages. The Issues panel (`IssuesTray.tsx`, rules in docs/design-system.md "Issues panel") is docked under the viewport in every stage but Machine: one header line ("Issues" + an icon and number per severity, zeros greyed, words in the tooltips) at a fixed height; its list is closed on a first visit and opens only from the header or a count (which filters), then keeps the user's choice; new issues never open it. Validate's pre-flight lists the checks with counts, the panel lists the issues. Machine is picked in the top bar (searchable popover); the rail shows the Machine stage only while the build volume is unknown.
- App settings (`src/core/settings.ts`, zod per field, localStorage `buildroom.settings`; never in the build or project file): mouse navigation preset (`src/viewport/navigation.ts`: Buildroom / SolidWorks / Blender / Fusion; buttons mapped per press, left drag box-selects in the CAD presets), display units (`src/core/units.ts` formats lengths/areas/volumes/metrics; `src/app/LengthField.tsx` shows and takes inches, commits mm), units for files without units (inches: import scales by 25.4, `Part.unitsAssumed`), machine for new builds (`startMachineId()` in `src/machines`), viewport quality (`qualityProfile()` in `src/viewport/quality.ts`: Auto / High / Battery), viewport background (Match theme / Dark / Light: `src/app/viewport-scheme.ts` sets `data-theme` on the viewport element, so its overlays read that theme's `--vp-*` tokens; `VP_SCENE` in `src/viewport/colors.ts` holds the scene colours per scheme, `Viewport.setScheme`). Menu: `src/app/SettingsMenu.tsx`. Theme Light / Dark / System stays in `src/ui/theme.ts` (applied before first paint; `data-theme` on <html> is the effective theme). Smoke: `SMOKE_STEPS=$PWD/scripts/smoke/settings.ts`.
- Core model in `src/core/model/types.ts`; scene store + command runner in `src/core/model/store.ts` (zustand vanilla store, Immer patches); history in `src/core/commands/history.ts`; commands in `src/core/commands/ops/`, registered via `src/core/commands/index.ts`.
- Machine profiles: `src/machines/schema.ts` (zod), `src/machines/profiles/*.json` (generic SLS with unknown volume, plus 102 machines (40 polymer, 62 metal PBF) generated from `docs/research/pbf-build-volumes.csv` (its `family` column sets `technology`) by `npx tsx scripts/machines-from-csv.ts`; only build volume, shape (box/cylinder) and source come from the table, everything else 0, all `verified: false`; `sourceStatus: 'unconfirmed'` marks third-party figures), loaded by `src/machines/index.ts` (default EOS P 396). Picker in the top bar and the Machine stage, grouped by technology then vendor; machines whose technology has no module (metal) are listed greyed out and `machine.select` refuses them; `machine.select` and `machine.setBuildVolume` are commands.
- Viewport (`src/viewport/`): `viewport.ts` (WebGPU/WebGL2 renderer, render on demand via `invalidate()`, adaptive quality while interacting (`quality.ts`: sharp by default, pixel ratio and LOD drop only when the median frame is slow, floor 60% of the device ratio, every gesture starts sharp), `?stats` overlay), `parts.ts` (instanced parts per LOD level), `bind.ts` (store → viewport sync). Hosted by `src/app/ViewportHost.tsx`. `?debug` exposes `window.__buildroom` for smoke tests.
- Import: `src/io/import.ts` (format detection, `prepareMesh` clean-up shared by every reader (drops triangles whose corners welded together, with a note in the import report), re-centring, analysis summary; runs in the worker), `src/geometry/worker.ts` keeps canonical meshes and transfers GPU copies, `src/geometry/client.ts` (main-thread mesh registry + worker proxy). Command `parts.import`; parts without a file placement go to the first free spot on the plate (`src/core/model/arrange.ts`).
- Import formats: `src/io/formats.ts` lists every format (label, extensions, mesh/cad) and feeds the file dialog's accept list, the empty-viewport hint, the palette keywords and the unsupported-file message. `src/io/import.ts` maps each format to its reader in `src/io/importers/` (readers return raw parts in mm, Z up; `finish()` re-centres and summarises), sniffs content when the extension is missing, and `importAny` opens zip/gzip and reads every model inside (glTF buffers resolved from the same zip). Y-up formats (glTF, Collada, X3D, VRML) are turned to Z-up; metre formats to mm unless the part would exceed 5 m (then read as mm, with a warning). One part per object/node/body, transforms baked in; only 3MF items and AMF constellations keep file placements. STEP/IGES/BREP: `importers/cad.ts` (occt-import-js WASM, fetched on the first CAD file; tessellation quality Coarse/Normal/Fine in Settings, `src/io/import-settings.ts`; parts named after their STEP product). Fixtures: `test/fixtures/formats/` from `spikes/geometry/make-format-fixtures.ts` (part of `npm run fixtures`); CAD tests use occt-import-js's own sample files. Each part keeps its own source file and format (`WorkerPart.source`), so a zip can hold mixed formats.
- 3MF: `src/io/importers/3mf.ts` (fflate + attribute scanner, no DOMParser in workers): units, components (flattened, incl. production `p:path`), one part per object, one instance per build item. Writing: `src/io/writers/3mf.ts` (`modelXmlChunks` yields the model XML in ~64 KB pieces, leaving out triangles that repeat a vertex; `package3mf` deflates them as they come through `src/io/writers/zip.ts`, an own minimal ZIP writer with sizes and CRC in every local header). The export returns compressed chunks straight into a Blob, so no step holds the whole document. Fixtures `Batch_tray.3mf`, `Assembly_cm.3mf` from `spikes/geometry/make-3mf-fixtures.ts` (part of `npm run fixtures`).
- LOD: `src/geometry/lod.ts` (meshoptimizer, levels share the vertex buffer; ≥2,000-triangle parts get up to 2 coarser levels at 25% and 6%), built in the worker at import. The viewport picks a level per instance from its size on screen, one level coarser while interacting; selected parts stay at full detail. `?stats` overlay has a Detail override.
- Selection + gizmo: `src/viewport/interaction.ts` (click / Shift+click / Shift+drag box / Alt+click = next copy behind the selected one; picking in `PartLayer.pick`: nearest first, only drawn meshes, section caps count, clipped points don't; TransformControls drag is a viewport-only preview and commits one `instances.move|rotate|scale` command on release; the gizmo is restyled by `src/viewport/gizmo-style.ts`: one arrow per axis + the XY square for Move, the three axis rings for Rotate, axis tokens at 70% opacity, thin pickers that start away from the pivot; in Move mode a press on a selected copy slides the selection on the plate (`slideOnPlate`, Ctrl snaps 10 mm), anywhere else a drag orbits). Numeric transform in `src/app/TransformSection.tsx`. Other commands: `instances.delete`, `instances.duplicate`, `instances.dropToFloor` (exact, from the worker mesh), `instances.arrange` (2D, no overlaps; previewed from the Place panel and the palette). Shortcuts in `src/app/shortcuts.ts`.
- M2 issues: worker `inspect` (`src/geometry/inspect.ts`) → `src/core/issues/` (store, `mesh-issues.ts`, `thickness.ts` queue). Tray in `src/app/IssuesTray.tsx`, Inspect panel `src/app/InspectSection.tsx`. View modes Shaded / Issues (status tints + highlighted triangles) / Wall thickness (heatmap, `src/viewport/heatmap.ts`).
- Repair: `src/geometry/repair.ts` (degenerate/duplicate removal, BFS orientation + outward shells, hole fill by centroid fan; non-manifold left as an issue). Command `parts.repair` creates a new mesh id (undo restores the old one). Mesh lifetime: `src/core/model/mesh-gc.ts` frees meshes no build, history patch or pin uses (`releaseMesh()` in `geometry/client.ts` clears the registry, the worker copy and every cache listening to `meshes.onRelease`); preview meshes are inspected but their wall thickness is measured only once they are in the build. Preview-before-commit framework: `src/core/commands/preview.ts` (command `preview()` → Apply/Cancel bar).
- Wall thickness: pool of nested workers inside the geometry worker (`src/geometry/thickness-worker.ts`), results streamed in 8k-triangle chunks; BVH built `indirect` so triangle ids stay valid.
- Technology modules: `src/tech/polymer-pbf` (out-of-volume validator, metrics: parts, height, density), `src/tech/metal-pbf` (stub with a support stage, not wired in). The stage rail shows the module's stages; the top bar shows its metrics.
- M3 quantities: `parts.setQuantity` (new copies keep the last copy's orientation, go to free plate spots; lowering removes the newest unlocked copies), `instances.setLocked` (L). Copies are set in the part card's Copies field (`src/app/PartCopies.tsx`, Inspect and Place). Commands run one after another (`run()` queues), so each sees its predecessor's build; undo/redo wait behind queued commands. Every command and export is a job (`startJob()` in the store): `src/app/JobStrip.tsx` shows any job over 200 ms with progress and Cancel in every stage; `src/core/commands/abortable.ts` makes Cancel return at once while a worker call finishes in the background.
- M3 overlap/spacing check: `src/geometry/placement.ts` in the geometry worker (one BVH per mesh in its own space, shared by every copy; a copy keeps only its transform, inverse and world box; sweep on X; overlap = surface intersection by a dual-BVH walk (`bvhcast`) or containment by ray parity, so parts in a cavity are fine; spacing = own triangle-triangle distance, with the other copy's BVH walked closest-first and pruned by box distance, so cost follows where the surfaces meet, not the triangle count). Queue in `src/core/issues/placement.ts` (debounced 250 ms) → `collision` (error) and `spacing` (warning) issues with a point. Spacing: machine `defaults.minSpacing` when known, else the user value in the Place panel (`src/core/place/settings.ts`, default 3 mm, labelled a starting point). Technology modules opt in with `placement.checkSpacing`.
- M3 auto-nest: `build.autoNest` (`src/core/commands/ops/nest.ts`) → geometry worker `autoNest` → its own worker (`src/nesting/nest-worker.ts`, terminated to cancel) running `src/nesting/auto-nest.ts`: heightmap-nest passes (orders × strides), each better result streamed into the preview (instances drawn at the new transforms via `previewHost().moveInstances`); Apply commits what is on screen. Locked copies are rasterised into the heightmap and packed around; copies are grouped by mesh + rotation/scale, which is baked in. Orientation freedom: Any / Turn on Z / Keep. Fixes for overlap, spacing and out-of-volume issues open this preview.
- M3 metrics: worker `crossSections` (shoelace per slice, 1 mm) → `src/core/place/stats.ts`; tech `metrics()` gets it via `MetricsContext`; `detail` metrics (part volume, peak cross-section) show only in the Place panel's Build section with the cross-section chart (`src/app/CrossSectionChart.tsx`).
- M4 Validate: `src/core/stages/release.ts` (pre-flight: parts, machine volume, mesh quality, placement; errors block, running checks wait; mesh and placement are `pending`, not green, while the build is empty) → `src/app/ValidateSection.tsx`; rail shows ✓ when ready.
- M4 Export: output adapters in `src/io/adapters/` (`index.ts` registry, machine `outputs` decide which show): `3mf-build` (written in the geometry worker by `threemf.ts`: one object per part, one item per copy; labelled copies become their own engraved objects) and `job-summary` (`job-summary.ts`: printable HTML job sheet + CSV part list). Export stage `src/app/ExportSection.tsx` (blocked until pre-flight is green, "Export anyway" override); the top bar Export button opens it.
- M4 geometry commands (all with preview, new mesh ids, undo): `parts.scale` (per-axis %, nothing else: unit fixes are File units on the part card; `src/app/ScaleSection.tsx`), `parts.cut` (axis plane in part coordinates via manifold-3d `splitByPlane` in `src/geometry/cut.ts`; each copy becomes one copy of each piece, in place; `src/app/CutSection.tsx`), `instances.label` (`src/geometry/label.ts`: 16-segment single-stroke font, placed by raycast on a chosen side, engraved by manifold subtract at export; labels are instance data until then and drawn by `src/viewport/labels.ts`; `src/app/LabelSection.tsx`).
- Viewport benchmark: open the app with `?bench` (`src/app/bench.ts`, `src/app/BenchSection.tsx`; scene data in `public/bench/`, copied from `spikes/viewport/public/`).
- Design system (`docs/design-system.md`): shadcn/ui components in `src/ui/components/`, tokens in `src/ui/tokens.css` (dark default, light = mockups; Theme in the Settings menu: Light / Dark / System), gallery at `?ui`. `app.css` holds layout only. Token contrast is tested (`test/ui/contrast.test.ts`).
- Samples: `npm run samples` (`scripts/make-samples.ts`, shapes in `scripts/samples/shapes.ts`, manifold-3d) writes original Christmas parts to `public/samples/` with `manifest.json` (types + fetch in `src/io/samples.ts`). Clean set (7 STL + `Advent_tray.3mf`) and one part per planted issue (open edges, flipped, thin wall, non-manifold, inches). Offered from the empty viewport (`src/app/samples.ts`: fetch → `parts.import`, one undo step) and the Add menu in the parts column. `test/samples.test.ts` checks clean = no issues, broken = exactly the planted issue, size budget.
- M5 command palette: Ctrl/Cmd+K or the top bar search (`src/app/CommandPalette.tsx`, cmdk via `src/ui/components/command.tsx`). Commands come from `src/core/commands/palette.ts`: a command's `palette` field says whether choosing it runs it, opens its preview or opens its stage's panel (`hidden` for gizmo-driven ones); only available commands show, current stage first. The palette also offers selection/tools, stages, view modes, machines (once the user types), samples and the theme.
- M5 empty states: every panel says what to do next while empty (`EMPTY` and `SELECT_HINT` in `src/app/ContextPanel.tsx`; Validate and Export carry their own empty notes).
- Performance check: `SMOKE_HASH='?debug' SMOKE_STEPS=$PWD/scripts/smoke/perf.ts npx tsx scripts/smoke.ts /tmp/p.png --drop <8 fixture STLs>` reports main-thread long tasks per action on a 200-copy build.
- Save and open (`src/app/project.ts`, format in `src/io/project.ts`): a build is saved as `<name>.buildroom.3mf`, a standard 3MF (every part once, one item per copy, labels not engraved) that also holds `Metadata/buildroom.json` (the build: name, machine, volume entry, parts with quantities and analysis, copies with transforms, locks, labels) and each mesh bit-exact in `Metadata/buildroom/mesh-<n>.bin`, plus the check settings that live outside the build (minimum wall, spacing, auto-nest rotations and grid: `build.settings`, undoable). Written and read in the geometry worker (`saveProject`/`openProject`). Ctrl+S, the build menu and the palette save; in Chrome/Edge Save writes back to the file it was opened from or last saved to (File System Access), elsewhere it downloads. Add, Ctrl+O or a drop of one saved build runs `build.open` (replaces the build, one undo step; when it replaced parts the toast offers "Add its parts instead"); the build menu and palette have Open build. `build.new` starts an empty build on the same machine (undoable).
- Autosave (`src/app/autosave.ts`, storage `src/io/autosave-db.ts`): 800 ms after a build change the geometry worker writes it to IndexedDB (each mesh once by id, the manifest, stale meshes deleted in the same transaction). On load the build is restored without an undo entry (`loadBuild` in the store), with a toast offering Start new. One tab autosaves (Web Locks `buildroom-autosave`); others say so. `?bench` and `?noautosave` skip it. The beforeunload prompt only guards changes autosave does not have. The build menu (chevron next to the name, `BuildMenu` in `TopBar.tsx`): New, Open, Save, Save as, and where the build is kept (this browser / which file); a warning dot replaces the chevron only when the browser is not keeping the build. Smoke: `SMOKE_HASH='?debug' SMOKE_STEPS=$PWD/scripts/smoke/save-open.ts`.
- Headless smoke check of the built app: `npx vite build && npx tsx scripts/smoke.ts /tmp/shot.png [--drop files…]`; `SMOKE_STEPS=scripts/smoke/transform.ts` drives real mouse/keyboard input (select, gizmo drag, undo, duplicate, delete).

## 4. Scene model

```ts
type Id = string;
type Mat4 = Float32Array; // column-major, 16 values

interface Build {
  id: Id;
  machineId: Id;
  materialId: Id;
  technology: TechnologyId;          // copied from the machine profile
  parts: Record<Id, Part>;
  instances: Record<Id, Instance>;
  supports: Record<Id, Support>;     // reserved; always empty for polymer PBF
}

interface Part {                     // one source geometry
  id: Id;
  name: string;
  source: { fileName: string; format: SourceFormat };   // stl, 3mf, obj, ply, off, amf, gltf, dae, x3d, wrl, 3ds, step, iges, brep
  unitsDetected: 'mm' | 'cm' | 'in' | 'unknown';
  meshId: Id;                        // geometry lives in the geometry store, not in React state
  analysis?: AnalysisSummary;
  quantity: number;                  // requested copies
}

interface Instance {                 // one placed copy of a part
  id: Id;
  partId: Id;
  transform: Mat4;
  locked: boolean;
  label?: { text: string; placement: LabelPlacement };
}

interface Support {                  // reserved for metal PBF / VPP
  id: Id;
  instanceId: Id;
  meshId: Id;
  kind: string;                      // defined by the technology module
}
```

**Geometry store:** meshes are `{ positions: Float32Array; indices: Uint32Array }`, keyed by `meshId`.
Workers own the canonical copy; the viewport holds GPU buffers. Parts that differ only by transform share one mesh (instancing).

## 5. Commands and history

```ts
interface CommandContext {
  build: Readonly<Build>;
  selection: Id[];                   // instance ids
  machine: MachineProfile;
  geometry: GeometryClient;          // comlink proxy to workers
  signal: AbortSignal;
  progress(fraction: number, message?: string): void;
}

interface Command<P = void> {
  id: string;                        // 'part.scale', 'build.autoNest'
  label: string;                     // shown in the palette and the history
  stages: StageId[];                 // where it is offered
  shortcut?: string;
  isAvailable(ctx: CommandContext): boolean;
  defaultParams?(ctx: CommandContext): P;
  preview?(ctx: CommandContext, params: P): Promise<PreviewHandle>; // ghost geometry / overlay
  apply(ctx: CommandContext, params: P): Promise<Patch[]>;          // Immer patches; inverse stored for undo
}
```

- The history stores forward + inverse patches per command. Geometry changes create a new `meshId`; old meshes stay until the history entry is dropped.
- Long commands report progress and honour `signal` (cancel).
- Every command is reachable through the command palette.

## 6. Issues and validation

```ts
interface Issue {
  id: Id;
  severity: 'error' | 'warning' | 'info';
  kind: string;                      // 'open-edges', 'thin-wall', 'out-of-volume', 'spacing', ...
  instanceId?: Id;
  partId?: Id;
  location?: { triangles?: Uint32Array; point?: [number, number, number] };
  message: string;                   // plain language, one sentence
  fixCommandId?: string;             // one-click fix when available
}

type Validator = (build: Build, machine: MachineProfile) => Issue[] | Promise<Issue[]>;
```

- Analysis validators (mesh quality) are generic and live in `core/` + `geometry/`.
- Placement and release validators (spacing, volume, technology rules) come from the technology module.
- The **Validate** stage is green only when no `error` issues remain.

## 7. Plug-in interfaces

### Technology module

```ts
type TechnologyId = 'polymer-pbf' | 'metal-pbf' | 'vpp' | 'mex';

interface TechnologyModule {
  id: TechnologyId;
  label: string;
  stages: StageId[];                 // polymer: no 'support' stage; metal adds it
  placement: {
    mode: 'volume-3d' | 'plate-2d';  // SLS/MJF fill the volume; metal sits on the plate
    autoPlace: Command<AutoPlaceParams>;
  };
  validators: Validator[];
  metrics(build: Build, machine: MachineProfile): BuildMetric[]; // density, height, cross-section per Z
  supportGenerator?: Command<unknown>;                            // metal / VPP only
}
```

### Machine profile (JSON, validated with zod)

```json
{
  "id": "eos-p396",
  "vendor": "EOS",
  "model": "P 396",
  "technology": "polymer-pbf",
  "buildVolume": { "x": 340, "y": 340, "z": 600 },
  "origin": "center-bottom",
  "keepOut": [],
  "defaults": { "minSpacing": 0, "layerThickness": 0 },
  "materials": ["pa12"],
  "outputs": ["3mf-build", "job-summary"],
  "verified": false
}
```

- Numeric values must be checked against vendor datasheets before `"verified": true`. Never invent machine data. Leave a field at `0` with `verified: false` rather than guess.
- v1 profiles (polymer PBF): EOS P 396, EOS P 770, HP MJF 5200, HP MJF 5420, Formlabs Fuse 1+, Farsoon (one model), Prodways (one model), generic SLS.

### Output adapter

```ts
interface OutputAdapter {
  id: string;                        // '3mf-build', 'job-summary', later 'eos-native', ...
  label: string;
  technologies: TechnologyId[];
  validate?(build: Build, machine: MachineProfile): Issue[];
  export(build: Build, ctx: CommandContext): Promise<{ fileName: string; blob: Blob }[]>;
}
```

## 8. UX rules

- **Layout:** stage rail (left) · parts column (the parts, and the selected part under the list) · viewport (centre) · context panel (right, the build at the current stage) · issues tray (bottom, the build's issue list) · top bar (machine, build metrics, undo/redo, export).
- **Stages:** Inspect → Place → Validate → Export (Machine shows only while the build volume is unknown; parts are added any time from the parts column). Users may jump between stages; the rail shows what still blocks release.
- **One subject per area.** Selection drives the part inspector under the parts list; the stage drives the context panel. No modal dialogs for operations; parameters live in the part inspector with live preview.
- **Numeric + direct:** every gizmo transform has numeric input next to it.
- **Issues:** click an issue → camera frames it, triangles highlighted, fix button offered.
- **Empty states teach:** every empty panel says what to do next in one sentence.
- **Keyboard:** `Ctrl/Cmd+K` palette, `Ctrl/Cmd+Z` / `Shift+Ctrl/Cmd+Z`, `V/W/E` select/move/rotate, `R` Scale part, `C` Cut, `T` Label (scale means the part; a single copy is scaled only under Advanced in Transform), `F` frame selection, Alt+click the part behind the selected one, `0/7/1/3` iso/top/front/right view, `Del` remove, `Ctrl/Cmd+D` duplicate.
- **Copy:** plain language, sentence case, no jargon without explanation.

## 8a. UI rules (design system: docs/design-system.md, gallery: ?ui)

1. Compose, don't style: app code uses src/ui components and patterns only. No colours, font sizes, radii or shadows in src/app; no raw `<button>`/`<input>`.
2. New action = one entry in src/app/actions.ts (label, icon, keys, when, run|preview). Never add an item to a toolbar, menu or palette by hand.
3. New operation with parameters = a ToolPanel (live preview, Cancel/Apply pinned, Enter/Esc).
4. New viewport overlay = ViewportOverlay with a zone; never absolute pixel offsets.
5. One primary button in view: `Button` defaults to outline and `variant="primary"` is opt-in, for the stage's next step (NextStepButton), Apply in a preview, or an empty state's one action. Rows and names are the link (no "Show" buttons). Selected = soft accent; filled accent only for primary and the active tool on the viewport. One active tool: modes and part tools are one radio group (`activeTool()` in actions.ts, `checked`); view toggles such as Section are independent states (`pressed`, soft accent + ring).
6. Words come from docs/glossary.md. Labels, numbers and verbs; explanations go in Hint.
7. Colour budget: at rest a view shows one primary fill, the selection, and status colour only on status icons and problem geometry (affected triangles, out-of-volume hatch; whole copies get the muted `VP.*Tint`). Labels, badges, notes, links and counts stay neutral; success colour only in transient results. Show a fact once, where it is acted on (issue counts: rail badge + Issues tray; legends list only colours on screen). Error red, warning yellow, info blue, success green.
8. New component or state = a gallery case in both themes; include before/after screenshots in the PR (there is no visual test script yet).
9. Presses and drags go through `startDrag` (src/ui/pointer-drag.ts): pointer capture, one end on release/cancel/blur/Esc, a sticky 4 px click-vs-drag threshold, no text selection. A click after a drag, or a press that only closed a menu, selects nothing.
10. Panes: every docked pane is a `usePane` + `PaneHandle` (resizable, hideable, remembered, size independent of content). Resizing or toggling a pane never moves or rescales the viewport scene; only explicit framing does (`Viewport.reanchor`).
11. If a rule blocks you, change the system (token, component, registry) in its own commit and say so in the PR; never work around it locally.
12. One subject per area: the parts column is the parts and the selected part (list on top, inspector below: card, checks, transform, part tools); the context panel is the build at the current stage and never changes on selection; the Issues tray is the build's issue list. New controls go where their subject lives.
13. Calm (docs/design-system.md, "Calm"): regions never come and go, nothing opens by itself, background work shows only in the status line, acknowledge any input within 100 ms, animate only overlays.

`npm run lint` checks rules 1, 9 and part of 7 (raw colours, controls, `title=`, Tailwind arbitrary values, inline styles other than positions and CSS variables, font size/radius/shadow/z-index from tokens). The baseline only covers code that existed before; never raise it to let a new problem in. Pieces not built yet (ToolPanel, ViewportOverlay, glossary, `test:visual`) arrive with the consistency foundation; until then follow the nearest existing pattern.

## 9. Performance budgets

| Metric | Budget |
|---|---|
| Frame rate with 300 instances / 10M triangles | 60 fps target, never below 30 |
| Main-thread task | < 16 ms; anything longer goes to a worker |
| First feedback after file drop | Bounding box placeholder < 1 s |
| UI freeze during any operation | None > 100 ms |
| Auto-nest (polymer, ~200 instances) | First result < 30 s, improves while running |

## 10. Milestones

| Milestone | Scope | Done when |
|---|---|---|
| Spikes | Viewport perf, geometry in workers, 3D nesting heuristic | Go / no-go on stack recorded in §11 |
| M1 Foundation | Shell, viewport, STL/3MF import, machine picker, transforms + gizmo + numeric, undo | Batch import arranged on a real machine profile |
| M2 Inspect | Issue detection + overlay, auto-repair, wall-thickness heatmap | Broken fixtures flagged and repaired in one click |
| M3 Place | Instances, collision/spacing check, 3D auto-nest, live metrics | Full build packed automatically |
| M4 Validate + export | Pre-flight, 3MF export, job summary; cut, label, scale | Files → 3MF end to end |
| M5 Polish | Command palette, previews, empty states, performance | Concept demo |

## 11. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-05 | Browser-native, Three.js imperative viewport | Zero install, cloud fit; React re-renders kept out of the render loop |
| 2026-12-05 | Polymer PBF first, technology modules for the rest | Polymer has no supports and showcases 3D nesting; metal plugs in later |
| 2026-12-05 | Stop at a placed build (3MF); output adapters for machine formats later | Open standard first; proprietary formats need partners |
| 2026-12-05 | Own half-edge analysis/repair, manifold-3d for booleans | Permissive licences; kernel stays replaceable |
| 2026-12-05 | Spike: geometry stack confirmed | Import + topology < 0.5 s per 1M triangles; manifold cut/boolean ~1 s per 1M (worker). Wall thickness ~3.6 s per 1M → worker pool + progressive results |
| 2026-12-05 | Spike: heightmap nesting as v1 baseline, client-side | 186 instances in 1 s, 744 in 3.3 s, 15–16% density, 0 overlaps. Next: full voxel occupancy (under overhangs, cavities), multi-start |
| 2026-12-05 | Spike: viewport fails 10M target on integrated GPU → M1 adds render-on-demand, per-part LOD (`meshoptimizer`, MIT), adaptive pixel ratio | Intel Gen-9 laptop, WebGPU: 39 fps at 2.5M, 21.6 fps at 10M triangles. Whole build usually in view, so culling helps little. Re-measure after M1, target ≥ 55 fps orbiting 10M |
| 2026-12-05 | Spike: geometry worker confirmed in the browser | 517k-triangle analysis + wall thickness: 3,250 ms UI freeze on the main thread vs 85 ms in a worker. Transfer buffers, don't copy |
| 2026-12-05 | Design system: shadcn/ui (Radix + Tailwind v4) with our tokens as the theme; IBM Carbon as the pattern reference for dense panels, numeric input and issue states; dark theme by default, light (mockup) theme as an option. Guide in `docs/design-system.md`. Mockups stay the source of truth for layout | Owned component code (easy to change while the UX is refined), accessible Radix behaviour, one token file for both themes. Dependencies: radix-ui, tailwind-merge, clsx, tailwindcss, @tailwindcss/vite, tw-animate-css (MIT), class-variance-authority (Apache-2.0), lucide-react (ISC). Supersedes the M1 note that Radix waits for M5 |
| 2026-12-05 | Unknown machine values stay 0 in the profile; the user can enter a build volume per build (`build.machineOverrides`) | Never invent machine data, but a build still needs a volume to place into. The entry is labelled as user-entered and never written back to the profile |
| 2026-12-05 | M1 picking raycasts the instanced meshes as drawn (current LOD level); `three-mesh-bvh` not used yet | Selected parts are always at full detail, so a click picks what the user sees; no main-thread BVH build (>16 ms on large parts). Move BVH into the worker when M2/M3 need exact queries |
| 2026-12-05 | M1 dependencies: react, react-dom, zustand, immer, zod, meshoptimizer, @vitejs/plugin-react | All MIT. Radix UI and cmdk deferred to M5 (palette); native controls suffice for M1 |
| 2026-12-05 | M1 viewport: render on demand, per-part LOD (2 coarser levels at 25% / 6%, chosen per instance by screen size, one level coarser while interacting), adaptive pixel ratio while interacting (steps between 0.5× and device ratio to hold ~60 fps) | SPIKES.md §1 requirements. Benchmark re-run with `?bench` (same scene and camera as the spike, plain vs M1 mode); real-hardware numbers pending |
| 2026-12-05 | Imported meshes are re-centred (XY centre at 0, lowest point at Z = 0); 3MF item transforms are composed with that offset | Gizmo and numeric position act on the part's bottom centre; file placement is preserved exactly |
| 2026-12-05 | Minimum wall is a user setting in Inspect, default 0.8 mm (the spike's test value), not machine or material data | No verified material data yet; the UI says it is a starting point. Move to material profiles when they exist |
| 2026-12-05 | Hole filling = centroid fan per boundary loop; non-manifold edges are reported, not auto-fixed | Simple, always watertight for closed loops; good for the small CAD-export holes seen so far. Revisit (ear clipping / manifold-3d) when real customer files show large or non-planar holes |
| 2026-12-05 | Built-in sample library: procedurally generated original parts (Christmas theme) committed to `public/samples/`, loaded through `parts.import`; broken samples each carry exactly one planted issue | New users can try the full flow without their own files; generated, so no third-party asset licences; same import path as user files keeps undo and placement identical. Budget < 100 KB per file |
| 2026-12-05 | Wall-thickness pool lives inside the geometry worker (nested workers, each gets a transferred copy) | Keeps the main thread out of it entirely; SharedArrayBuffer would need cross-origin isolation headers we can't rely on in every host |
| 2026-12-05 | Machine profiles generated from the researched build-volume table; default machine EOS P 396 (340 × 340 × 600 mm, EOS datasheet). Each profile stores its source URL and `sourceStatus` (manufacturer / unconfirmed); unconfirmed figures are flagged in the picker. Cylindrical chambers (Sintratec) are `buildVolumeShape: 'cylinder'` (x = y = diameter): out-of-volume checks use the radius, arrange uses the inscribed square. `verified` stays false: only the volume was checked, not the other profile values | Never invent machine data, but a new build should open on a machine with a known volume. Generic SLS keeps an unknown volume, so the user-entry path stays |
| 2026-12-05 | Metal PBF machines are in the machine table (`family` = `metal-pbf`) and listed in the picker, greyed out; `machine.select` refuses a machine whose technology has no module | Max asked for a longer machine list including metal; the metal workflow (supports, plate placement) doesn't exist yet, so choosing one would offer polymer tools that don't apply. Only manufacturer-page figures were added; makers whose pages show no figure (Nikon SLM, TRUMPF) were left out rather than filled from third parties |
| 2026-12-05 | M3 overlap check: three-mesh-bvh `intersectsGeometry` + containment by ray parity; spacing by our own triangle-triangle distance over the BVH, not `closestPointToGeometry` | `closestPointToGeometry` (0.10) returned 0 mm for real copies exactly 3 mm apart (Housing_top, Lever_arm; regression test in `test/placement.test.ts`). Overlap = error, too-close = warning (spacing is user-entered until material data exists) |
| 2026-12-05 | M3 auto-nest = spike heightmap nest, multi-pass (volume/height/footprint order × stride 2 then 1), best result streamed; wall margin = minimum spacing; preview budget 30 s, direct apply 8 s | 8 fixture parts × 25 (200 copies) packed into 340 × 340 × 600 mm: first result 2.1–2.5 s headless (software GPU, CPU-bound), 0 overlaps, 0 spacing problems. Under overhangs and cavities stay empty (column heightmap); full voxel occupancy is the next improvement |
| 2026-12-05 | Commands run serially (`run()` queue) | An Enter + blur double commit ran two quantity changes on the same build and added twice the copies; serial runs make every command see the latest build |
| 2026-12-05 | Release gate: Validate is green only with no errors and no checks running; Export is blocked until then, with an explicit "Export anyway" | CLAUDE.md §6; the override keeps test exports possible without hiding that the build is not releasable |
| 2026-12-05 | Labels are instance data (text + point/normal/height/depth in part coordinates) and are engraved only at export (manifold subtract per labelled copy, cached per part + label) | Keeps placing and nesting instanced and fast; one engraved object per labelled copy in the 3MF. Engraving (not embossing) works on any surface the ray hits and never adds height |
| 2026-12-05 | Label font: own 16-segment single-stroke font (A–Z, 0–9, - _ / + =), stroke ≥ 0.5 mm | No font dependency or licence; readable at 4–5 mm text height for powder-bed serials. A real outline font can replace it later |
| 2026-12-05 | Cut keeps both pieces in the part's frame (no re-centring), so every copy's pieces stay exactly where the copy was | The user sees the split in place; arrange or auto-nest separates them |
| 2026-12-05 | Command palette lists only commands available now; commands with parameters open their panel, commands with a preview open it, the rest run. `cmdk` (MIT) added | Running a parameterised command with defaults would skip preview-before-commit; listing unavailable commands buried the useful ones |
| 2026-12-05 | `instances.arrange` is previewed (it can move every copy); delete, duplicate and drop to plate apply at once with undo | A preview on single-key actions (Del, Ctrl+D) adds a step for no gain; arrange rearranges the whole plate, so the user should see it first |
| 2026-12-05 | M5 performance pass (`SMOKE_STEPS=scripts/smoke/perf.ts`, 8 fixture parts × 25 = 200 copies, headless software GPU): issues tray counted copies once per row (O(issues × copies)) → one memoised count, and draws at most 100 rows. Undo on 200 copies: longest main-thread task 167 → 63 ms. Remaining long tasks (60–170 ms) are software-GPU frames | Budget is no freeze > 100 ms (§9); headless frames are CPU-rendered, so they need the real-hardware benchmark to judge |
| 2026-12-05 | Adaptive interaction quality rewritten (`src/viewport/quality.ts`, unit-tested): each gesture starts at full resolution and detail; the pixel ratio steps down 15% only when the median of 8 frames is over 1.25× budget, floor max(0.75, 60% of the device ratio), back up when fast; coarser LOD only after slow frames; full quality 120 ms after the gesture | Max: everything went blurry on every interaction. Cause: the first frame sample of each gesture was the idle gap, so every orbit cut resolution 20% and it ratcheted to 0.5× (code audit #2); also the old version dropped to 0.75× and coarser LOD unconditionally |
| 2026-12-05 | Mesh lifetime: unused meshes are freed when no command or preview runs (live = build + any history patch + pinned); preview meshes get no wall-thickness run until applied | Code audit #1: every scale/cut/repair preview value leaked a mesh in the worker and on the main thread and started a full thickness run, and Validate waited on those runs. §5's "old meshes stay until the history entry is dropped" is now enforced |
| 2026-12-05 | Undo/redo queue behind running commands (immediate when idle); `runNow` refuses patches if the build changed underneath | Code audit #6: Ctrl+Z during a long command undid the entry before it and the command's patches landed on a different build |
| 2026-12-05 | One job strip for all long work (commands and export), shown after 200 ms; Cancel resolves at once and ignores the worker's late result instead of interrupting it | Code audit #3, CLAUDE.md §1.1. Interrupting would mean terminating the geometry worker, which holds the canonical meshes; late results are freed by mesh-gc |
| 2026-12-05 | Overlap/spacing check: one BVH per mesh in mesh space, shared by all copies, instead of a world-baked copy + BVH per copy | Code audit #4: memory grew with copies × triangles. Cross-checked on 150 random rotated/scaled pairs (identical results); 100 copies: 151 → 21 ms first check |
| 2026-12-05 | manifold-3d WASM loads in the worker via Vite `?url` (`locateFile`), plain `Module()` in Node tests | Same code path for tests and the browser; the wasm ships as an asset |
| 2026-12-05 | A batch import selects nothing (a single new copy is still selected); in Place, "Auto-nest build" is always the primary and "Only N selected" is a secondary option. The context panel shows the stage's own section first, resets its scroll per stage, and Validate/Export leave out the transform. A beforeunload prompt guards a non-empty build | UX audit (findings 1–3): a selection left over from import or Inspect narrowed auto-nest to one copy; stage content sat below the selection's details; a reload lost the build without warning. Autosave is still to come |
| 2026-12-05 | Panel skeleton (menu and flow review, batch 1): fixed header/body/drawer in every stage; operations as tabs in a selection drawer instead of always-open sections; parts outline the same in every edit stage; History behind undo; issues tray a strip when empty; Machine out of the rail (searchable top bar picker, rail step only while the volume is unknown). New components: Popover, Tabs (shadcn/Radix) | Review findings F1, F2, P1, P2, R1, H1: content moved with stage and selection, Scale/Cut/Label sat open when they did not apply, History repeated everywhere, Machine is a setting rather than a step. https://claude.ai/artifact/F6cRQ1Z47CNRTNaUWnYTnh |
| 2026-12-05 | Clarity pass (menu and flow review, batch 2): status on every rail stage; editable build name (part of the model, names the export files); one verb per action; shortcuts only in tooltips and the palette; stage icons; one viewport toolbar, no editing in review stages; neutral parts with colour only for state; history labels from `Command.describe`, quick repeats merged by `mergeKey`; result toast with Undo as the live region | Review findings R2, R4, A2, T1, T2, T3, C1–C3, P3, P4, L1–L4, L6, L7, H2, H3, A1. Material stays out of the top bar until profiles list materials (none do). https://claude.ai/artifact/F6cRQ1Z47CNRTNaUWnYTnh |
| 2026-12-05 | Scale means the part: the gizmo has Move and Rotate only, R opens Scale part; per-copy scale stays as a numeric row under Advanced in Transform and says when a copy differs | Max's choice (menu and flow review P6). Shrinkage and unit fixes apply per part in powder bed work; one copy scaled differently is usually a mistake |
| 2026-12-05 | Viewport controls in three clusters by job (edit tools left edge, view modes top right, camera by the triad), icons with tooltips; Wireframe and X-ray view modes | Max's feedback: one strip mixed how you see, what you change and where you look. X-ray shows copies nested inside or under others. Proposal: https://claude.ai/artifact/MucaqQYxgUAZbcykHAatxq |
| 2026-12-05 | Part tools float next to the selection; picking one turns the context panel into that tool (back with Esc or ‹). Replaces the selection drawer with tabs | Max: the drawer that popped up on a click was unclear (where and why). Tools now appear where the eye is and the panel shows one thing at a time. Facts moved to the name's tooltip and the tool header |
| 2026-12-05 | Parts column between the rail and the viewport in every stage; "Add" (files, samples, Ctrl+O) replaces the Import stage | Max: a common parts list and import as "add part". Parts are what you work on in every stage and you add them throughout a build, so neither belongs to one stage |
| 2026-12-05 | Top bar: build and machine left, actions right, nothing else (volume to the machine tooltip, metrics to the viewport corner in Place/Validate/Export, search and history as icons, "Not saved" as a dot). Panel text pass: explanations moved into ⓘ hints | Max: less is more, should be intuitive without reading. The bar is glanced at constantly, so it holds only what applies everywhere |
| 2026-12-05 | Import formats behind one registry (`src/io/formats.ts`): STL, 3MF, OBJ, PLY, OFF, AMF, glTF/GLB, Collada, X3D, VRML, 3DS with own worker parsers (no new dependency), zip/gzip via fflate, STEP/IGES/BREP via `occt-import-js` 0.0.23 (LGPL-2.1, Open CASCADE as a separate WASM module, ~7.6 MB, 3.1 MB gzipped, loaded only on the first CAD file). One part per object/node/body with transforms baked in; Y-up formats turned Z-up; metres to mm unless the part would exceed 5 m | Max: "as many imports as possible". Own parsers keep the worker free of DOM-dependent loaders (Three.js Collada/AMF/X3D loaders need DOMParser). LGPL is allowed via WASM linking (§1.7). Draco/meshopt-compressed glTF, PROTOs, Inline and VRML 1.0 are refused or skipped with a plain message |
| 2026-12-05 | Section view: clip planes per axis in a `ClippingGroup`, cut faces filled by back-face caps, view-only (no command), compact strip + on-plane handles instead of a panel | Max asked for a compact, icon-driven section tool with each axis on/off. Back-face caps need no stencil pass and work in WebGPU and WebGL2; they are exact for closed meshes, which release requires anyway. Slice is single-axis because several slabs intersect to almost nothing |
| 2026-12-05 | Out-of-volume shading in the fragment shader: hatch only what is outside the volume, tint the rest of the copy lightly (was: whole copy red) | Max: show which part sticks out, not just that a copy does. Per-fragment test against a uniform box/cylinder costs nothing on the CPU and follows the gizmo drag live |
| 2026-12-05 | One anchored part strip (modes, part tools, actions) replaces the floating part toolbar and the Move/Rotate strip; Select is the default mode (gizmo on W/E); part facts move to a part card at the top of the panel; Checks and Position stop being tools (issues and Transform show under the card) | Max: the floating bar covered the part, its info line sat over the viewport, and two bars acted on one part. Fixed places by job, same buttons in every stage. https://claude.ai/artifact/MucaqQYxgUAZbcykHAatxq (toolbars round 2) |
| 2026-12-05 | Parts list: names stay readable (stepper only on hover, no ×1, start-and-end truncation, fixed status column), resizable width, inline rename as an undoable command, the viewport's right-click menu on rows; rail marks are small corner counts | Max: names were cut off, the rail badges covered the icons, he wanted to rename parts, resize the list and right-click rows. One menu definition keeps the list and the viewport in step |
| 2026-12-05 | Layout v2: the strip holds modes only (Select/Move/Rotate + Scale/Cut/Label when a part is selected), hidden when not applicable; instant actions move to the part card and the right-click menu; tool headers show "Stage › Tool" | Max's layout review: mixing modes, actions and greyed tools in one strip was confusing. https://claude.ai/artifact/MucaqQYxgUAZbcykHAatxq (layout v2) |
| 2026-12-05 | View-mode registry: two independent choices, draw style (solid, wireframe, X-ray) × colour source (plain, issues, wall thickness, height), as two menus that show their current choice; height colouring is a TSL ramp on world Z in the part material | Max's layout review and the architecture review: six unlabeled icons were unreadable, and each new mode (spacing, height, focus) would otherwise add its own path. Height in the shader costs nothing on the CPU |
| 2026-12-05 | Placement overlap test walks both copies' BVHs together (`bvhcast`) instead of `intersectsGeometry` against a BVH-less geometry; spacing prunes by box-to-box distance, closest first | Output check: 3 nested copies of a 0.35M-triangle scan took 112 s (97% in `intersectsGeometry`, profiled) and reported a false collision (copies ≥ 7.6 mm apart); 2 copies of a 1.1M scan ran > 15 min and export queued behind it. Now 0.18 s and 0.5 s, identical results on 400 random rotated/scaled fixture pairs |
| 2026-12-05 | 3MF export streams: model XML as chunks, deflated as it comes by an own ZIP writer (local headers with sizes + CRC, no data descriptors); the worker returns compressed chunks for a Blob. Triangles with a repeated vertex index are skipped. Plain ZIP only (an entry past 4 GiB, ~55M triangles, throws) | Output check: one XML string hit V8's string limit at ~7.4M unique triangles ("Invalid string length") and took 3.5 GB for 6.5M; collapsed triangles made lib3mf reject the file (spec: v1, v2, v3 distinct). fflate's streaming `Zip` was tried first: lib3mf rejects its data-descriptor output. Now 10.9M triangles export at 0.46 GB peak and pass lib3mf strict and PrusaSlicer |
| 2026-12-05 | Import drops triangles that name a vertex twice (`dropCollapsed` in `geometry/mesh.ts`, applied by every reader through `prepareMesh`) and says how many in the import report | Output check: welding at 1e-4 mm collapsed 296 sliver triangles of the Buddha scan into zero-area triangles that paired edges 3–4 ways: 327 non-manifold + 104 flipped edges, a blocking error the scan does not have. Dropped: 33 non-manifold (real), 0 flipped. The 3MF spec forbids such triangles anyway |
| 2026-12-05 | Project file = a standard 3MF (`.buildroom.3mf`) with the build in `Metadata/buildroom.json` and every mesh as raw float32/uint32 in `Metadata/buildroom/`; not a proprietary format, and the history is not saved | One file to share that any slicer opens (parts where they were placed), while Buildroom reopens the whole build. Raw meshes make reopening bit-exact (same vertices and triangle order, collapsed triangles kept) and skip XML parsing, at about the size of the XML again. Labels stay editable rather than engraved |
| 2026-12-05 | Autosave to IndexedDB from the geometry worker, meshes keyed by mesh id and written once, one autosaving tab (Web Locks), restore on load without an undo entry; opening and New build are undoable commands that replace the build | The worker holds the canonical meshes, so nothing large crosses to the main thread; mesh ids never change content, so each save writes only the manifest plus new meshes. A second tab would overwrite the first one's build and delete its meshes. Dev dependency `fake-indexeddb` (Apache-2.0) for tests |
| 2026-12-05 | Cross-sections cached per mesh and orientation (`src/geometry/cross-sections.ts`): one area profile per mesh and linear part, sampled at step/50 and shifted by each copy's Z; copies that only turn about Z share one profile scaled by their XY area factor | Architecture review item 1: the old full rescan of every copy after every edit took 5.9 s for 200 copies of a 0.79M-triangle part and held the geometry worker; now ~1 ms after a move (first profile ~0.2 s). Within 1% of the exact slice areas in tests |
| 2026-12-05 | Changing the minimum wall re-thresholds the measured values (`rethreshold` in `src/core/issues/thickness.ts`) and repaints the heatmaps; it never measures again | Architecture review item 2: per-triangle distances do not depend on the minimum, only the thin list does; the old path re-ran the whole measurement (~3.6 s per million triangles) |
| 2026-12-05 | Machine keep-out zones are enforced: copies in a zone are a `keep-out` error for every technology (`src/core/issues/keep-out.ts`), auto-nest packs around the zones as fixed boxes; overlap/spacing fixes and wording come from the technology module (`placement.autoPlaceCommandId`, `spacingReason`); 3D auto-nest is offered only to `volume-3d` technologies; part volume and density count a copy's own scale | Architecture review item 13 (code audit 7, 8, 13): profiles with keep-out zones would have been ignored silently as the machine list grows; core named a polymer command and powder-bed wording. The 2D arrange does not avoid keep-out yet (the check flags it); wall thickness still ignores per-copy scale |
| 2026-12-05 | One BVH per mesh (`src/geometry/bvh.ts`, WeakMap on the mesh): wall thickness, label placement and the overlap/spacing check reuse it; the thickness pool gets a serialised copy (mesh + BVH) instead of building its own, and big meshes get fewer pool workers (copies capped at 768 MB) | Architecture review item 4: the pool built the BVH once per worker (up to 6×) and held 6 full copies (~1.3 GB for a 7.2M-triangle scan); labels rebuilt it per click. Main-thread picking still has no BVH |
| 2026-12-05 | Check settings are build data: `build.settings` (minimum wall, spacing, auto-nest rotations and grid) changed by `build.setSettings` (undoable, quick repeats merge) and saved inside the build; `issuesStore.minWall` is a mirror for the panels; files saved before keep working (their `manifest.settings` is read) | Architecture review item 7: they lived in UI stores, so undo skipped them and save/open needed a side channel (`app/build-settings.ts`, now gone). New build keeps the current settings |
| 2026-12-05 | One session lifecycle: `loadBuild` starts a new session (history cleared, `onNewSession` listeners drop the open preview, lagging overlap results and the focused issue; `sessionId()` for async work), and waits behind running commands like undo; restore skips while a command runs. One release path per side for mesh-derived data: main thread `meshes.onRelease` (now also label spots and pruned overlay merges), worker `forgetMesh` in `src/geometry/mesh-resources.ts` (placement BVHs and copies, cross-section profiles); worker mesh ids are made and recognised only there; `startIssues` and `startPlacementChecks` return stop functions | Architecture review item 6: a restore during a command failed that command with "the build changed", a preview of the old build survived the swap, and worker caches lived until their next run pruned them. Open and New build stay undoable commands, so they are not new sessions |
| 2026-12-05 | The overlap/spacing check runs in ~12 ms slices in the geometry worker (`checkPlacementAsync`, a generator yielding per copy and per pair, resumed after a zero-delay MessageChannel task); a newer check aborts the running one | Architecture review item 5: one worker serves commands and background checks; a long check (1.3 s for three 0.35M-triangle copies after PR 18) made the next command wait for all of it, now for one slice. A second worker would double mesh memory. Inspect (one pass per new mesh) still runs whole |
| 2026-12-05 | App settings: few only (mouse preset, units, machine for new builds, viewport quality), one typed module kept on the device, apart from build settings. Lengths stay mm in the model; only text and fields convert. Unitless files read as inches are scaled at import (new mesh) and marked `unitsAssumed` | Max approved these four (plus theme System and a viewport background: Match theme, Dark or Light; no custom themes); every setting is a choice pushed onto the user, so the rest waits for material profiles. Display conversion at the edges keeps CLAUDE.md §1.5 intact; scaling at import keeps placement, checks and export unit-free |
| 2026-12-05 | Lint with oxlint + Stylelint, not ESLint; own rules as an oxlint JS plugin; existing problems baselined per file and rule | UI review P7 (consistency foundation, Max's OK): nothing stopped drift. The repo is on TypeScript 7, which has no JS API, so typescript-eslint can't parse it; oxlint parses TS/JSX natively and runs ESLint-style JS plugins. A count baseline lets the rules be errors on new code from day one without a cleanup PR first. oxlint and stylelint are MIT |
| 2026-12-05 | Tokens for type (11/12/13/15 px), corners (4/6/10), control sizes (28 viewport, 32 panel), one overlay elevation, z-index and motion; errors are red in panels and viewport (`--bad` #fa4d56 dark / #da1e28 light, `--vp-error`, `--vp-affected`) with filled status shapes | UI review P4 and section 4 (Max's OK): 10 font sizes, 12 radii and 7 shadows had drifted, errors were orange while the highlighted area was red. Token names avoid Tailwind's (`--corner-*`, `--elevation-overlay`, `--type-*`); theme.css maps Tailwind's `text-*`, `rounded-*` onto them, so shadcn components follow (body text 14 → 13 px) |
| 2026-12-05 | One `IconButton` (label, icon, keys, pressed/checked, disabledReason; surface viewport / panel / ghost) and one `Toolbar` (arrow keys between buttons) in `src/ui/components/icon-button.tsx`; every menu is a Radix dropdown menu (`dropdown-menu.tsx`, current choice = check on the right): right-click / parts-list menu (anchored at the pointer), build menu, history, Display, Colour by, Add. Settings stays a popover (it holds fields, not commands) | UI review section 4 and N5 (Max's OK): three toolbar button styles (`TB`, the strip's `Btn`, `.vp-icon-btn`) and five hand-rolled `.menu` popovers with their own arrow-key code. Radix gives typeahead, roles, focus return and one look |
| 2026-12-05 | Action registry `src/app/actions.ts`: one entry per user action (id, label, icon, keys, `visible`, `disabled` with a reason, `pressed`, `run`, wrapped `commandId`); the part strip, part card, right-click menu, camera toolbar, palette and global keys render from it; a command an action wraps is listed in the palette as the action while it applies. Label is offered in Inspect and Place | UI review P1 (Max's OK): part actions were defined in four places that had drifted (Lock in place vs Lock, the palette's Move tool skipped the edit mode, keys hard-coded in shortcuts.ts). The review's layout v2 difference: a tool that appears and disappears by stage undoes "always in the same place" |
| 2026-12-05 | Glossary `docs/glossary.md` with a test that fails on banned synonyms in UI strings of `src/app` (palette keywords and class names exempt): issue (not problem), Checks (not pre-flight / build health), Frame (tooltip says selection or all parts), Solid, Lock, Auto-nest, Rotation Free · Z only · Fixed, Import files… | UI review N1 (Max's OK): the same thing had two or three names across panels, menus and the palette |
| 2026-12-05 | Panes crop the viewport instead of rescaling it: the camera keeps a lens in window pixels (`src/viewport/lens.ts`, `setViewOffset`); a pane change keeps it, a window resize moves its centre at the same scale, explicit framing re-anchors. One `Pane` (`usePane`/`PaneHandle`) for the parts column, context panel and issues tray; the tray opens at a remembered height and its list scrolls | Max: opening or dragging the bottom pane made the viewport jump (same vertical FOV on a shorter canvas shrinks and re-centres the scene). Debounce, re-fit or an overlaying pane still move or hide the build; cropping keeps every part on its pixel (test/viewport/lens.test.ts, checked headless for tray, panel and parts drags). https://claude.ai/artifact/KV3j8drKyZvtvxBXGgpZYF |
| 2026-12-05 | One subject per area: the selected part's card, checks, transform and Scale/Cut/Label move from the context panel to an inspector under the parts list (split line between them); the context panel shows only the stage; parts column 216 → 240 px | Max's layout review: the right panel switched between stage, part and tool on every click, and selecting a part pushed Placement below the fold. Outliner-over-properties as in Blender and PrusaSlicer. https://claude.ai/artifact/YZLMeePFC9ANjmtX4BtcWo |
| 2026-12-05 | Tooltips let the pointer through and close when it leaves their trigger (Provider `disableHoverableContent`, content `pointer-events-none`; `Hint` alone stays hoverable); a label's tooltip shows only when the label is cut off (`TruncatedTooltip`); parts-list rows have no hover controls, copies move to the part card | Max: tooltips stuck, jumped and covered the −/+ stepper when moving from a part name to it. Cause (reproduced headless): the name tooltip opened on the name's right edge, which is where the hover-revealed stepper sat; Radix kept it open while the pointer moved onto it; the pointer on the tooltip ended the row's :hover, the stepper hid, the name widened and the tooltip jumped right, the row was hovered again: a loop. The stepper also invited a secondary edit on every row |
| 2026-12-05 | Viewing first (layout v2 step 4): a view cube replaces the axis triad and the Top/Front/Right buttons (keys and palette stay), double-click frames a copy, zoom to cursor, framing by the box corners instead of a bounding sphere | Max: changing the view is far more common than moving parts by hand. The sphere fit left ~40% empty space around flat plates and long parts; the cube gives all six views and a turn handle in one small control |
| 2026-12-05 | The wall-thickness heatmap draws by vertex pulling: one attribute-less draw of 3 vertices per triangle; the vertex shader reads corner index, shared vertex and the triangle's value from three textures (`src/geometry/heat-textures.ts`, 8192 wide; positions RGBA32F, indices R32UI, values R32F), the fragment shader colours against a `minWall` uniform. Picking in this mode raycasts the part's own mesh with the heatmap's instance matrices. Meshes over ~22M triangles stay shaded | Architecture review item 8: the soup copy took 45 bytes per triangle on the main thread and again on the GPU (≈650 MB each for a 7.2M scan); now 24 per triangle each, no soup is built in the worker, and a new minimum wall changes a uniform instead of rewriting colours. Checked headless on WebGL 2 (`scripts/smoke/heatmap.ts`, in CI); WebGPU needs the laptop |
| 2026-12-05 | One press convention: `startDrag` (`src/ui/pointer-drag.ts`) for every handle, pane edge and viewport press: pointer capture, ends once on release or cancelled on pointercancel / lost capture / blur / Esc (drags put their value back, a gizmo drag commits nothing), sticky 4 px click-vs-drag threshold, a press that only closed a menu or popover clicks nothing, `.dragging` on <html> stops text selection; the shell is `user-select: none` (`.selectable` opts in); file-drop hint has a dragover watchdog; middle drag pans in the Buildroom preset. Lint rule `br/no-raw-drag` | Max: drags got stuck and things got selected unwantedly. Causes: pane handles listened on window without capture or cancel paths; the viewport's press state lived across presses and was judged only by the release point (an orbit back to its start selected, a gizmo-axis press left stale state); TransformControls has no pointercancel; clicking away from the right-click menu also deselected; enter/leave counting missed leaves. Smoke: `SMOKE_STEPS=$PWD/scripts/smoke/drag-click.ts` |
| 2026-12-05 | Picking = `PartLayer.pick`: every copy under the ray, nearest first, only meshes that are drawn (`visible`), section caps pickable, clipped points skipped; Alt+click takes the next copy behind the selected one and wraps | Max: clicks sometimes didn't select the part he aimed at when another was near or in front. Causes: three raycasts invisible objects, so the hidden Wall-thickness heatmap kept stale copies that were picked after moves (reproduced headless: a moved copy was still picked at its old spot); section caps were not pickable, so a click on a cut-open part picked the part behind it. Alt+click reaches parts inside or behind others (as in Blender and Fusion's select-through). Tests `test/picking.test.ts`, smoke `scripts/smoke/picking.ts` |
| 2026-12-05 | Tooltips open on pointer hover or keyboard focus (`:focus-visible`) only; programmatic focus never opens one (`TooltipTrigger` prevents Radix's focus handler); CI smoke `tooltips.ts` guards it | Max: "Colour by" tooltip popped up by itself with a part selected. Cause (reproduced headless): choosing from a Radix menu returns focus to its trigger, and Radix Tooltip opens on any focus, so the tooltip opened and stayed until focus moved |
| 2026-12-05 | Viewport visual rules (`docs/design-system.md`, Viewport visual rules): parts neutral, one hue per meaning, axis colours only on lines and marks, hatch = looking into material (neutral = section cut, red = outside the volume), overlays as lines. Section view: plane = thin axis-coloured outline around the build volume (no filled sheet), handle on the volume outline with a neutral tag, cut faces = the part's own grey darkened with a fine screen-space hatch (shares the instance colours; replaces `colors.cap` sand), shown only in Solid; labels dark neutral instead of yellow | Max: the section view looked wrong. In X-ray the opaque sand caps filled every part's inside (muddy tint), the blue sheet covered the build and read as a selection, the handle floated past the parts; yellow labels read as warnings |
| 2026-12-05 | Status marks on objects are `SeverityMark`s: hover names the issue, click shows it (select, frame, highlight; tray stays shut); summary counts follow their owner's click (stage button); facts (lock, ×N) get a tooltip only. CI smoke `status-marks.ts` | Max: the warning icon in a parts-list row drew attention but did nothing and said nothing. Common pattern (VS Code explorer, Figma layers, Fusion browser): a status badge on an item is a shortcut to the problem |
| 2026-12-05 | Data textures never set `internalFormat` (WebGPU takes it verbatim as the GPU format; both backends derive it from format + type); a part switches to its heatmap only after the heatmap's textures and pipeline compile on the GPU without a validation error (`gpuVerifier` in `src/viewport/heatmap.ts`), otherwise it stays shaded with a console warning. Place names why auto-nest is off (`autoNestBlocker`: technology, volume, no parts, every copy locked) | Max: Colour by › Wall thickness made the part disappear on WebGPU. `internalFormat = 'R32UI'` (a WebGL name) made the index texture invalid, so the heatmap drew nothing while it replaced the part. A colour mode must never hide geometry. The same screenshot said "Needs a build volume" on EOS P 396: the only copy was locked, and every reason showed as a missing volume. Guards: `test/heat-gpu-formats.test.ts`, `test/nest.test.ts` |
| 2026-12-05 | One active tool: the strip's modes and part tools are one radio group (`activeTool()` = open part tool, else the edit mode); an open tool hides the gizmo and closing it brings the mode back; view toggles are drawn as soft on/off states, not as tools | Max: with Scale open, Move still showed as selected, so two tools looked active. Common pattern in CAD/DCC apps; the registry decides it once and a test guards it |
| 2026-12-05 | Unit fixes are a fact on the part, not a scale: "File units" (mm / cm / inch) on the part card of a part whose file has no units, command `parts.setUnits` (scales from the units it was read in to the chosen ones, so picking again never compounds; undoable; saved with the build); Scale part is plain percentages, its From inches / From centimetres buttons are gone | Max: the buttons were unclear and each press multiplied again (1000% after a few clicks). The units issue stays until units are chosen, even when mm is confirmed |
| 2026-12-05 | Quiet gizmo (layout v2 step G): only one arrow per axis + the plate square (Move) and the axis rings (Rotate), muted axis colours, thin pickers away from the pivot; no free-move centre, side planes, view ring or trackball. In Move mode the part itself is the main handle: drag it to slide on the plate | Max: the axes were too much and didn't fit the theme, and a highlighted arrow stole the drag he meant as an orbit. The default pickers reached the pivot (0.2 radius cones, a 0.2 octahedron, a 0.25 trackball sphere), so most presses on a small part grabbed a handle. Dragging the part is what slicers do; the arrows stay for a constrained axis |
| 2026-12-06 | Picking tests each drawn level through a BVH built off the main thread on first pick (`src/viewport/pick.ts`, three-mesh-bvh's worker, `indirect` so triangle ids never change); hover tests the coarsest level until it is ready, clicks stay exact | Health review N4: three's InstancedMesh raycast cost 40 ms per 1M-triangle copy under the ray (405 ms for a row of 10) and hover picked every 120 ms. Now ~1 ms with the BVH, ~24 ms on the coarse level before it. Replaces the M1 decision "three-mesh-bvh not used for picking" |

## 12. Working agreements for Claude Code

- Read this file first. Update §11 when a decision changes, and §3 when the layout changes.
- Keep core types in `core/model/types.ts` as the single source of truth.
- New operation = new command file + registration + test with a fixture. No direct store mutation.
- Geometry algorithms get unit tests on fixtures in `test/fixtures/` (including non-manifold and broken files).
- Do not add a dependency without checking its licence against §1.7 and logging it here.
