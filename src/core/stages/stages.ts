import type { StageId } from '../model/types';

export interface StageDef { id: StageId; label: string }

/** Workflow order shown in the stage rail. Users may jump between stages. */
export const STAGES: StageDef[] = [
  { id: 'machine', label: 'Machine' },
  { id: 'import', label: 'Import' },
  { id: 'inspect', label: 'Inspect' },
  { id: 'place', label: 'Place' },
  { id: 'validate', label: 'Validate' },
  { id: 'export', label: 'Export' },
];
