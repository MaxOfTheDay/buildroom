import type { TechnologyId, TechnologyModule } from '../core/model/types';
import { polymerPbf } from './polymer-pbf';

/** Technology modules wired into the app. metal-pbf is a stub and deliberately not listed. */
const modules: Partial<Record<TechnologyId, TechnologyModule>> = { 'polymer-pbf': polymerPbf };
export function getTechnology(id: TechnologyId): TechnologyModule | undefined { return modules[id]; }
