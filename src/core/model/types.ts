/**
 * Core types: the single source of truth for the scene model (CLAUDE.md §4–§7).
 * Technology-agnostic: nothing here names a process or a machine.
 */
export type Id = string;
/** Column-major 4×4 matrix, 16 values. Treat as immutable: replace, never mutate. */
export type Mat4 = Float32Array;
export type Vec3 = [number, number, number];

export type TechnologyId = 'polymer-pbf' | 'metal-pbf' | 'vpp' | 'mex';
export type StageId = 'machine' | 'import' | 'inspect' | 'place' | 'validate' | 'export';
