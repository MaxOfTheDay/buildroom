import type { StageId } from '../model/types';

export interface StageDef { id: StageId; label: string }

/** All stages in workflow order; the technology module decides which are shown. */
export const STAGES: StageDef[] = [
  { id: 'machine', label: 'Machine' },
  { id: 'import', label: 'Import' },
  { id: 'inspect', label: 'Inspect' },
  { id: 'support', label: 'Supports' },
  { id: 'place', label: 'Place' },
  { id: 'validate', label: 'Validate' },
  { id: 'export', label: 'Export' },
];

/** Stages where parts are edited. Review stages (Machine, Validate, Export) show no gizmo, transform tools or drawer. */
export const EDIT_STAGES: StageId[] = ['import', 'inspect', 'support', 'place'];
export const isEditStage = (s: StageId) => EDIT_STAGES.includes(s);
