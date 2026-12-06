import { describe, expect, it } from 'vitest';
import { wallUnder } from '../src/geometry/label';
import { boxMesh } from '../src/geometry/client';
import { labelWallIssues, setLabelWallMeasure } from '../src/core/issues/label-wall';
import { issueCopyProblems } from '../src/core/issues/copy';
import { emptyBuild, translation } from '../src/core/model/build';

describe('wall under a label', () => {
  it('measures the part straight in from the spot', () => {
    const box = boxMesh(40, 20, 3);
    expect(wallUnder(box, [0, 0, 3], [0, 0, 1])).toBeCloseTo(3, 3);
    expect(wallUnder(box, [0, -10, 1.5], [0, -1, 0])).toBeCloseTo(20, 3);
  });

  it('warns when an engraving leaves less than the minimum wall, never for raised labels', async () => {
    setLabelWallMeasure(async () => 1);
    const b = emptyBuild('eos-p396', 'polymer-pbf');
    b.parts.p = { id: 'p', name: 'Tag', source: { fileName: 't.stl', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 2 };
    const label = (depth: number, raised = false) => ({ text: '01', placement: { point: [0, 0, 1] as [number, number, number], normal: [0, 0, 1] as [number, number, number], height: 5, depth, ...(raised ? { raised } : {}) } });
    b.instances.a = { id: 'a', partId: 'p', transform: translation([10, 0, 0]), locked: false, labels: [label(0.5)] };
    b.instances.b = { id: 'b', partId: 'p', transform: translation([0, 0, 0]), locked: false, labels: [label(0.5, true)] };
    expect(labelWallIssues(b, 0.8)).toEqual([]); // measuring: nothing guessed
    await new Promise((r) => setTimeout(r, 0));
    const found = labelWallIssues(b, 0.8);
    expect(found.map((i) => i.instanceId)).toEqual(['a']);
    expect(found[0].detail).toBe('0.5 mm left (min 0.8 mm)');
    expect(found[0].location?.point).toEqual([10, 0, 1]);
    expect(issueCopyProblems(found[0])).toEqual([]);
    expect(labelWallIssues(b, 0.4)).toEqual([]);
  });
});
