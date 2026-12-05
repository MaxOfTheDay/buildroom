/// <reference lib="webworker" />
/** One auto-nest run per worker: the geometry worker terminates it to cancel. */
import { expose } from 'comlink';
import { autoNest, type AutoNestOptions, type AutoNestResult, type NestGroup } from './auto-nest';
import type { Mesh } from '../geometry/mesh';

const api = {
  run(groups: NestGroup[], fixed: Mesh[], opt: AutoNestOptions, onImprove: (r: AutoNestResult) => void) {
    return autoNest(groups, fixed, opt, onImprove);
  },
};
export type NestWorkerApi = typeof api;
expose(api);
