import { useEffect, useState } from 'react';
import { Button } from '../ui/components/button';
import { scene } from '../core/model/store';
import { formatSummary } from '../io/formats';
import { loadSampleManifest } from '../io/samples';
import { actionIcon, actionState, getAction, runAction, useActionContext } from './actions';
import { autosaveStore } from './autosave';

/** The sample build's own summary, when the manifest carries one ("Christmas workshop: 24 copies, 3 issues to fix"). */
function useSampleSummary(): string | undefined {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let alive = true;
    loadSampleManifest().then((m) => {
      const b = (m as { build?: { name?: string; copies?: number; issues?: number } }).build;
      if (!alive || !b?.name) return;
      const parts = [b.copies && `${b.copies} copies`, b.issues && `${b.issues} issue${b.issues === 1 ? '' : 's'} to fix`].filter(Boolean);
      setText(parts.length ? `${b.name}: ${parts.join(', ')}` : b.name);
    }, () => {});
    return () => { alive = false; };
  }, []);
  return text;
}

/** `?sample` opens straight into the sample build (a demo link), once autosave has had its chance to restore. */
function useSampleLink() {
  useEffect(() => {
    if (!/[?&]sample\b/.test(location.search)) return;
    let done = false;
    const go = () => {
      if (done || autosaveStore.getState().status === 'starting') return;
      done = true; stop();
      if (Object.keys(scene.getState().build.instances).length === 0) runAction('samples.addBuild');
    };
    const stop = autosaveStore.subscribe(go);
    go();
    return stop;
  }, []);
}

/**
 * The empty workspace's one card (first-run review, round 2: option A): a title, two ways in with the sample
 * build as the one primary, and Open build. The stages are on the rail and the formats on the Import tile, so the
 * card names neither again. Words come from the action registry, the format registry and the sample manifest.
 */
export function Welcome() {
  const c = useActionContext();
  useSampleLink();
  const sample = actionState('samples.addBuild', c), files = actionState('files.add', c), open = actionState('build.open', c);
  const sampleNote = useSampleSummary() ?? getAction('samples.addBuild').explore?.hint;
  return (
    <section className="welcome" aria-label="Get started">
      <h2>Start a build</h2>
      <div className="welcome-paths">
        <Button variant="primary" className="welcome-tile" disabled={!sample.ok} onClick={() => runAction('samples.addBuild')}>
          {actionIcon(getAction('samples.addBuild'), c)}<b>Try the sample build</b><span>{sampleNote}</span>
        </Button>
        <Button variant="outline" className="welcome-tile" disabled={!files.ok} onClick={() => runAction('files.add')}>
          {actionIcon(getAction('files.add'), c)}<b>{files.label}</b><span>{formatSummary()}, or drop them anywhere</span>
        </Button>
      </div>
      <div className="welcome-more">
        <Button variant="link" size="xs" disabled={!open.ok} onClick={() => runAction('build.open')}>{open.label}</Button>
      </div>
    </section>
  );
}
