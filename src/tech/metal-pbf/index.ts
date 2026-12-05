/**
 * Metal powder bed fusion: STUB ONLY. Proves the technology interface holds a process with
 * a support stage and plate placement. Not registered in the UI.
 */
import type { TechnologyModule } from '../../core/model/types';

export const metalPbfStub: TechnologyModule = {
  id: 'metal-pbf',
  label: 'Metal powder bed fusion (not available yet)',
  stages: ['machine', 'import', 'inspect', 'support', 'place', 'validate', 'export'],
  placement: { mode: 'plate-2d', autoPlaceCommandId: 'instances.arrange', checkSpacing: true },
  validators: [],
  metrics: () => [],
  supportGeneratorCommandId: 'metal.generateSupports', // not implemented
};
