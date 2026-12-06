import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three/webgpu';
import { useScene, select } from '../core/model/store';
import { useIssues } from '../core/issues/store';
import { instanceBounds } from '../core/model/bounds';
import { meshes } from '../geometry/client';
import { partLabel } from '../core/model/diff';
import { issueText } from '../core/issues/copy';
import type { Id, Issue } from '../core/model/types';
import type { Viewport } from '../viewport/viewport';
import { IconButton } from '../ui/components/icon-button';
import { SeverityIcon } from '../ui/components/severity';
import { showIssue } from './IssuesTray';

/** At most this many parts get a marker; past it only errors are marked (the tray lists the rest). */
const MAX_MARKERS = 24;
/** Markers closer than this on screen merge into one that names how many parts it stands for. */
const MERGE_PX = 26;

const rank = (i: Issue) => (i.severity === 'error' ? 0 : i.severity === 'warning' ? 1 : 2);

interface Anchor { partId: Id; issue: Issue; count: number; instanceId: Id; p: THREE.Vector3 }
interface Spot { key: string; x: number; y: number; anchors: Anchor[] }

/**
 * Colour by Issues: a status mark above each part with a problem (docs/design-system.md, viewport rule "Marks find
 * problems"), the same icon as its row in the parts list. One per part at its first affected copy, errors before
 * warnings; on large builds only errors, and marks that would overlap on screen merge. Click = select the part and
 * show its worst issue, like the row's mark. Only on-screen parts get one: marks are status, not handles, so they
 * are not pinned to the edge (the rail and the tray already count what is off screen).
 */
export function IssueMarkers({ vp }: { vp: Viewport }) {
  const build = useScene((s) => s.build);
  const issues = useIssues((s) => s.issues);
  const colour = useIssues((s) => s.colour);
  const [spots, setSpots] = useState<Spot[]>([]);

  const anchors = useMemo(() => {
    if (colour !== 'issues') return [];
    const byPart = new Map<Id, Issue[]>();
    for (const i of issues) if (i.partId && i.severity !== 'info' && build.parts[i.partId]) byPart.set(i.partId, [...(byPart.get(i.partId) ?? []), i]);
    let parts = [...byPart.entries()].map(([partId, list]) => ({ partId, list: list.sort((a, b) => rank(a) - rank(b)) }));
    parts.sort((a, b) => rank(a.list[0]) - rank(b.list[0]));
    if (parts.length > MAX_MARKERS) parts = parts.filter((p) => p.list[0].severity === 'error').slice(0, MAX_MARKERS);
    return parts.flatMap(({ partId, list }): Anchor[] => {
      const issue = list[0];
      const inst = (issue.instanceId && build.instances[issue.instanceId]) || Object.values(build.instances).find((i) => i.partId === partId);
      const b = inst && instanceBounds(meshes.info(build.parts[partId].meshId), inst.transform);
      return inst && b ? [{ partId, issue, count: list.length, instanceId: inst.id, p: new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]) }] : [];
    });
  }, [build, issues, colour]);

  useEffect(() => {
    const v = new THREE.Vector3();
    let last: string | undefined;
    const update = () => {
      const w = vp.container.clientWidth, h = vp.container.clientHeight;
      const next: Spot[] = [];
      for (const a of anchors) {
        v.copy(a.p).project(vp.camera);
        if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) continue;
        const x = Math.round((v.x + 1) / 2 * w), y = Math.round((1 - v.y) / 2 * h);
        const near = next.find((s) => Math.abs(s.x - x) < MERGE_PX && Math.abs(s.y - y) < MERGE_PX);
        if (near) near.anchors.push(a); else next.push({ key: a.partId, x, y, anchors: [a] });
      }
      const key = next.map((s) => `${s.key}:${s.x},${s.y},${s.anchors.length}`).join(';');
      if (key !== last) { last = key; setSpots(next); }
    };
    update();
    const off = vp.onCamera(update);
    return () => { off(); };
  }, [anchors, vp]);

  const name = (a: Anchor) => partLabel(build.parts[a.partId]?.name ?? '');
  return <>{spots.map((s) => {
    const first = s.anchors[0];
    const more = s.anchors.length - 1;
    const label = more ? `${name(first)} and ${more} more: ${issueText(first.issue)}` : `${name(first)}: ${issueText(first.issue)}${first.count > 1 ? ` (+${first.count - 1} more)` : ''}`;
    const show = () => {
      const ids = new Set(s.anchors.flatMap((a) => Object.values(build.instances).filter((i) => i.partId === a.partId).map((i) => i.id)));
      select([...ids]);
      showIssue(first.issue); // frames it; a placement issue narrows the selection to its copy
    };
    return (
      <span key={s.key} className="vp-issue-mark" data-count={more ? more + 1 : undefined} style={{ left: s.x, top: s.y }}>
        <IconButton surface="viewport" label={label} tooltipSide="top" icon={<SeverityIcon severity={first.issue.severity} decorative />} onClick={show} />
      </span>
    );
  })}</>;
}
