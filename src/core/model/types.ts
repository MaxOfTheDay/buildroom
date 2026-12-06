/**
 * Core types: the single source of truth for the scene model (CLAUDE.md §4–§7).
 * Technology-agnostic: nothing here names a process or a machine.
 */
import type { Patch } from 'immer';

export type { Patch };
export type Id = string;
/** Column-major 4×4 matrix, 16 values. Treat as immutable: replace, never mutate. */
export type Mat4 = Float32Array;
export type Vec3 = [number, number, number];

export type TechnologyId = 'polymer-pbf' | 'metal-pbf' | 'vpp' | 'mex';
export type StageId = 'machine' | 'import' | 'inspect' | 'support' | 'place' | 'validate' | 'export';
export type SourceFormat = 'stl' | '3mf' | 'obj' | 'ply' | 'off' | 'amf' | 'gltf' | 'dae' | 'x3d' | 'wrl' | '3ds' | 'step' | 'iges' | 'brep';
export type Units = 'mm' | 'cm' | 'in' | 'unknown';
/** Units a file without units can be read in (the part card's File units). */
export type FileUnits = Exclude<Units, 'unknown'>;

// ---------------------------------------------------------------- scene model

export interface Build {
  id: Id;
  name: string;                      // shown in the top bar, used for export file names
  machineId: Id;
  materialId: Id;
  technology: TechnologyId;          // copied from the machine profile
  /** User-entered values for machine fields the profile leaves at 0 (unknown). */
  machineOverrides: { buildVolume?: { x: number; y: number; z: number } };
  /** Check and placement settings: part of the build, so they are undoable and saved with it. */
  settings: BuildSettings;
  parts: Record<Id, Part>;
  instances: Record<Id, Instance>;
  supports: Record<Id, Support>;     // reserved; always empty for polymer PBF
}

/** What auto-nest may do to a copy's orientation. */
export type Rotations = 'all' | 'z-only' | 'none';
/**
 * Settings that change what the checks say. User values until material profiles supply them; the
 * defaults are the spike's test values, which the UI labels as starting points.
 */
export interface BuildSettings {
  minWall: number;                   // mm, wall-thickness check
  spacing: number;                   // mm, used when the machine profile has no minimum spacing
  rotations: Rotations;              // auto-nest orientation freedom
  voxel: number;                     // mm, auto-nest grid
}

export interface Part {              // one source geometry
  id: Id;
  name: string;
  source: { fileName: string; format: SourceFormat };
  unitsDetected: Units;
  /** How a file without units was read, from Settings at import ('unknown' files only; unset = millimetres). */
  unitsAssumed?: 'mm' | 'in';
  /** Units the user chose for a file without units (parts.setUnits); once set, the file's units are decided. */
  unitsRead?: FileUnits;
  meshId: Id;                        // geometry lives in the geometry store, not in React state
  analysis?: AnalysisSummary;
  quantity: number;                  // requested copies
  /** Warning kinds the user accepted as designed for this part (parts.acceptIssue): shown as accepted, not counted. */
  accepted?: string[];
}

export interface Instance {          // one placed copy of a part
  id: Id;
  partId: Id;
  transform: Mat4;
  locked: boolean;
  /** Labels on this copy, in the order they were added (none = unlabelled; never an empty list). */
  labels?: InstanceLabel[];
}

/** One label on a copy, with what the Label tool reopens it with (no side = a clicked or suggested spot). */
export interface InstanceLabel { text: string; placement: LabelPlacement; template?: string; start?: number; side?: '+z' | '-z' | '+x' | '-x' | '+y' | '-y'; order?: 'selection' }

export interface Support {           // reserved for metal PBF / VPP
  id: Id;
  instanceId: Id;
  meshId: Id;
  kind: string;                      // defined by the technology module
}

/**
 * Where a label sits, in part coordinates (`raised`: embossed `depth` mm above the surface instead of engraved): surface point, the normal it was placed with (averaged over the
 * label's footprint when drawn and engraved), text height and engraving depth (mm), turn about the normal (degrees),
 * and `flat` to lay it on the tangent plane instead of wrapping it onto the surface.
 */
export interface LabelPlacement { point: Vec3; normal: Vec3; height: number; depth: number; rotation?: number; flat?: boolean; raised?: boolean }

export interface AnalysisSummary {
  triangles: number;
  volume: number;                    // mm³
  watertight: boolean;
  shells: number;
  openEdges: number;
  flippedTriangles: number;
}

/** Located mesh-quality findings for one mesh (computed in the geometry worker). */
export interface MeshInspection {
  meshId: Id;
  triangles: number;
  openEdges: number;
  holes: number;
  nonManifoldEdges: number;
  flippedTriangles: number;
  degenerateTriangles: number;
  shells: number;
  volume: number;
  /** triangles touching an open or non-manifold edge */
  edgeProblemTriangles: Uint32Array;
  /** triangles whose winding disagrees with their shell */
  flipped: Uint32Array;
  /** per-triangle wall thickness (mm, Infinity = none found); filled in progressively */
  thickness?: { minWall: number; perTriangle: Float32Array; done: number; thin: Uint32Array; /** smallest value measured so far (kept while streaming, so issues never rescan perTriangle) */ min?: number };
}

/** Local-space facts about a mesh, known on the main thread without the mesh itself. */
/** What validators may ask about geometry. `extent`: a copy's exact extent (geometry/extent.ts), undefined while it is measured. */
export interface ValidatorContext {
  info(meshId: Id): MeshInfo | undefined;
  extent?(meshId: Id, transform: ArrayLike<number>): import('../../geometry/extent').Extent | undefined;
}

export interface MeshInfo {
  id: Id;
  triangles: number;
  bounds: { min: Vec3; max: Vec3 };
  lodTriangles: number[];            // triangles per LOD level, [0] = full detail
}

// ---------------------------------------------------------------- machines

export interface MachineProfile {
  id: Id;
  vendor: string;
  model: string;
  technology: TechnologyId;
  process?: string;                  // process name from the source, display only
  buildVolume: { x: number; y: number; z: number }; // mm; 0 = unknown. Cylinder: x = y = diameter
  buildVolumeShape?: 'box' | 'cylinder'; // default box
  origin: 'center-bottom' | 'corner-bottom';
  keepOut: { min: Vec3; max: Vec3 }[];
  defaults: { minSpacing: number; layerThickness: number }; // mm; 0 = unknown
  materials: Id[];
  outputs: string[];
  verified: boolean;
  source?: string;                   // URL the build volume comes from
  sourceLabel?: string;              // short name of that source, e.g. 'eos.info datasheet'
  sourceStatus?: 'manufacturer' | 'unconfirmed'; // unconfirmed = third-party figure, not on a manufacturer page
  note?: string;                     // caveat from the research, e.g. the volume depends on the material
}

// ---------------------------------------------------------------- issues

export interface Issue {
  id: Id;
  severity: 'error' | 'warning' | 'info';
  kind: string;
  instanceId?: Id;
  partId?: Id;
  location?: { triangles?: Uint32Array; point?: Vec3 };
  /** What it is: a glossary noun phrase, at most 3 words, no part name, no full stop ("Open edges", "Too close"). */
  title: string;
  /** The measured fact, short, no advice ("12 edges · 2 holes", "2.1 mm from Star (min 3 mm)"). */
  detail?: string;
  /** Why it matters and what helps, one or two sentences; the same for every issue of a kind (shown in a hint). */
  hint?: string;
  fixCommandId?: string;
  /** Other copies the issue is about (an overlap's other copy): its fix moves them too. */
  others?: Id[];
  /** A warning the user accepted as designed: listed with severity 'info', counted nowhere, reopened from its row. */
  accepted?: boolean;
}

export type Validator = (build: Build, machine: MachineProfile) => Issue[] | Promise<Issue[]>;

// ---------------------------------------------------------------- commands

/** What commands may ask of the geometry workers (implemented in geometry/client.ts). */
export interface GeometryClient {
  info(meshId: Id): MeshInfo | undefined;
  /** Same vertices and triangles, bit for bit (an added file identical to a part already in the build). */
  sameMesh?(a: Id, b: Id): boolean;
}

export interface CommandContext {
  build: Readonly<Build>;
  selection: Id[];                   // instance ids
  machine: MachineProfile;
  geometry: GeometryClient;
  signal: AbortSignal;
  progress(fraction: number, message?: string): void;
}

export interface PreviewHandle { dispose(): void }

export interface Command<P = void> {
  id: string;                        // 'part.scale', 'build.autoNest'
  label: string;                     // shown in the palette and the history
  stages: StageId[];                 // where it is offered
  shortcut?: string;
  isAvailable(ctx: CommandContext): boolean;
  defaultParams?(ctx: CommandContext): P;
  preview?(ctx: CommandContext, params: P): Promise<PreviewHandle>;
  /** Returns Immer patches against ctx.build; the history derives the inverse. */
  apply(ctx: CommandContext, params: P): Promise<Patch[]>;
  /**
   * How the command palette offers it: run with default params (default), open its preview,
   * open the panel of its first stage (it needs parameters), or not at all (driven by the gizmo etc.).
   */
  palette?: 'run' | 'preview' | 'panel' | 'hidden';
  /** Selection to set after apply (instance ids). Optional. */
  selectAfter?(ctx: CommandContext, params: P, patches: Patch[]): Id[] | undefined;
  /** History label that names what changed ("Bauble × 1 → 4"), from the builds before and after. Defaults to `label`. */
  describe?(params: P, before: Readonly<Build>, after: Readonly<Build>): string;
  /** Consecutive runs with the same key, less than a second apart, merge into one history entry (stepper clicks). */
  mergeKey?(params: P): string | undefined;
  /** How close together runs with the same mergeKey must be to merge (default 1 s; Infinity = until another step comes). */
  mergeWindowMs?: number;
  /** Confirm the result: a toast with Undo and a brief highlight of the copies it changed (background work). */
  announce?: boolean;
  /**
   * The toast's words for what was done, past tense with names ("Repaired Bauble (3 copies) and Star").
   * Defaults to the history label.
   */
  result?(params: P, before: Readonly<Build>, after: Readonly<Build>): string;
}

// ---------------------------------------------------------------- technology modules (CLAUDE.md §7)

export interface BuildMetric {
  id: string; label: string; value: number; unit: string; digits?: number;
  /** shown in the Place panel only, not in the top bar */
  detail?: boolean;
}
/** What metrics() can read besides the build: mesh info, and measured cross-sections when available. */
export interface MetricsContext {
  info(meshId: Id): MeshInfo | undefined;
  crossSection?: { step: number; areas: Float32Array };
}
export interface AutoPlaceParams { spacing?: number }

/** Everything process-specific lives behind this interface, in tech/<module>/. */
export interface TechnologyModule {
  id: TechnologyId;
  label: string;
  stages: StageId[];                 // polymer: no 'support' stage; metal adds it
  placement: {
    mode: 'volume-3d' | 'plate-2d';
    /** Command id of the automatic placement (polymer: 3D nesting from M3; until then the 2D arrange). */
    autoPlaceCommandId: string;
    /** Check copies for overlaps and the minimum spacing (exact, in the geometry worker). */
    checkSpacing: boolean;
    /** Why copies closer than the minimum spacing are a problem, in one plain sentence (the technology's words). */
    spacingReason?: string;
  };
  /** Placement and release checks, run on the main thread: keep them cheap. */
  validators: ((build: Readonly<Build>, machine: MachineProfile, ctx: ValidatorContext) => Issue[])[];
  metrics(build: Readonly<Build>, machine: MachineProfile, ctx: MetricsContext): BuildMetric[];
  supportGeneratorCommandId?: string; // metal / VPP only
}

/** Writes the build in a target format (3MF build, job summary; machine-native formats later). */
export interface ExportContext {
  machine: MachineProfile;
  signal: AbortSignal;
  progress(fraction: number, message?: string): void;
  info(meshId: Id): MeshInfo | undefined;
  /** open issues at export time (the job summary lists them) */
  issues: Issue[];
  /** technology metrics at export time */
  metrics: BuildMetric[];
}
export interface OutputAdapter {
  id: string;                        // '3mf-build', 'job-summary', later 'eos-native', ...
  label: string;
  description: string;               // one sentence, shown in the Export panel
  technologies: TechnologyId[];
  export(build: Readonly<Build>, ctx: ExportContext): Promise<{ fileName: string; blob: Blob }[]>;
}


/**
 * One part a preview changes, as the preview bar lists it (fix buttons rule 4): its name, what changes on it, the
 * copies it lights on hover, and whether the fix still includes it (unticked = left as it is).
 */
export interface PreviewItem { id: Id; name: string; change: string; copies: Id[]; on: boolean }
