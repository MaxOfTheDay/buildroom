import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui/components/button';
import { Hint } from '../ui/components/hint';
import { Icon, type IconName } from '../ui/icons';
import { useScene, scene } from '../core/model/store';
import { STAGES } from '../core/stages/stages';
import { getTechnology } from '../tech';
import { FORMAT_LIST, formatSummary } from '../io/formats';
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
 * The empty workspace's one card (first-run review, proposal 1): what Buildroom is for, two ways in, the
 * workflow named once. Every word comes from the action registry, the format registry, the sample manifest
 * and the technology's stages, so it grows with the app.
 */
export function Welcome() {
  const c = useActionContext();
  useSampleLink();
  const technology = useScene((s) => s.build.technology);
  const stages = (getTechnology(technology)?.stages ?? STAGES.map((s) => s.id)).filter((s) => s !== 'machine');
  const sample = actionState('samples.addBuild', c), files = actionState('files.add', c), open = actionState('build.open', c), browse = actionState('samples.browse', c);
  const sampleNote = useSampleSummary() ?? getAction('samples.addBuild').explore?.hint;
  const wv = new URLSearchParams(location.search).get('wv');
  if (wv === 'a') return (
    <section className="welcome" aria-label="Get started">
      <h2 className="welcome-title-a">Start a build</h2>
      <div className="welcome-paths">
        <Button variant="primary" className="welcome-tile" disabled={!sample.ok} onClick={() => runAction('samples.addBuild')}>
          {actionIcon(getAction('samples.addBuild'), c)}<b>Try the sample build</b><span>{sampleNote}</span>
        </Button>
        <Button variant="outline" className="welcome-tile" disabled={!files.ok} onClick={() => runAction('files.add')}>
          {actionIcon(getAction('files.add'), c)}<b>{files.label}</b><span>{formatSummary()}, or drop them anywhere</span>
        </Button>
      </div>
      <div className="welcome-more">
        <Button variant="link" size="xs" onClick={() => runAction('build.open')}>{open.label}</Button>
      </div>
    </section>
  );
  if (wv === 'b') return (
    <section className="welcome-bar" aria-label="Get started">
      <span>Drop parts here, or</span>
      <Button size="sm" variant="primary" onClick={() => runAction('files.add')}>{files.label}</Button>
      <Button size="sm" onClick={() => runAction('samples.addBuild')}>Try the sample build</Button>
    </section>
  );
  if (wv === 'c') return (
    <section className="welcome-hint" aria-label="Get started"><span>Drop parts here</span></section>
  );
  return (
    <section className="welcome" aria-label="Get started">
      <h2>Prepare a build</h2>
      <p>Add parts, fix what is wrong, pack them and export the build.</p>
      <div className="welcome-paths">
        <Button className="welcome-tile" disabled={!sample.ok} onClick={() => runAction('samples.addBuild')}>
          {actionIcon(getAction('samples.addBuild'), c)}<b>{sample.label}</b><span>{sampleNote}</span>
        </Button>
        <Button variant="outline" className="welcome-tile" disabled={!files.ok} onClick={() => runAction('files.add')}>
          {actionIcon(getAction('files.add'), c)}<b>{files.label}</b><span>{formatSummary()}, or drop them anywhere</span>
        </Button>
      </div>
      <ol className="welcome-flow" aria-label="Workflow">
        {stages.map((s, k) => <li key={s}>{k > 0 && <ArrowRight aria-hidden="true" />}<Icon name={s as IconName} />{STAGES.find((x) => x.id === s)?.label ?? s}</li>)}
      </ol>
      <div className="welcome-more">
        <Button variant="link" size="xs" onClick={() => runAction('samples.browse')}>{browse.label}</Button>
        <Button variant="link" size="xs" onClick={() => runAction('build.open')}>{open.label}</Button>
        <Hint label="Supported files">{FORMAT_LIST}</Hint>
      </div>
    </section>
  );
}
