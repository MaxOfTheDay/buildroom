import { fetchSampleFiles, loadSampleManifest } from '../io/samples';
import type { Id } from '../core/model/types';
import { run, scene, setStage } from '../core/model/store';
import { setViewMode } from '../core/issues/store';

/**
 * Load built-in samples through the normal `parts.import` command (one undo step, normal placement).
 * `then: 'inspect'` switches to the Inspect stage with the Issues view on.
 */
export async function loadSamples(ids: Id[] | 'starter' | 'issues', then?: 'inspect'): Promise<boolean> {
  try {
    const list = typeof ids === 'string' ? (await loadSampleManifest()).sets[ids] : ids;
    const files = await fetchSampleFiles(list);
    const ok = await run('parts.import', { files });
    if (ok && then === 'inspect') { setStage('inspect'); setViewMode('issues'); }
    return ok;
  } catch (e) {
    scene.setState({ error: e instanceof Error ? e.message : String(e) });
    return false;
  }
}
