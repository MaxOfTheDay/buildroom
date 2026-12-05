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
