import { fetchSampleFiles, loadSampleManifest } from '../io/samples';
import type { Id } from '../core/model/types';
import { scene } from '../core/model/store';
import { importWithOffer } from './project';
import { setColour } from '../core/issues/store';

/**
 * Built-in samples go through the normal `parts.import` (one undo step) with fixed millimetre units,
 * and every copy goes to a free spot, so they never land on parts already in the build.
 */
async function importSamples(ids: Id[], copies?: number[], buildName?: string, what?: string): Promise<boolean> {
  try {
    const files = await fetchSampleFiles(ids);
    return await importWithOffer({ files, copies, unitless: 'mm', placeFree: true, buildName, what });
  } catch (e) {
    scene.setState({ error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** Add the sample build next to whatever is in the build (an empty build takes its name), and colour by issues so its planted issues show. */
export async function addSampleBuild(): Promise<boolean> {
  const m = await loadSampleManifest().catch((e: unknown) => { scene.setState({ error: e instanceof Error ? e.message : String(e) }); return undefined; });
  if (!m) return false;
  const ok = await importSamples(m.build.parts.map((p) => p.id), m.build.parts.map((p) => p.copies), m.build.name, 'Add sample build');
  if (ok) setColour('issues');
  return ok;
}

/** Add chosen sample parts, one copy each. */
export const addSamples = (ids: Id[]) => importSamples(ids);
