import { describe, expect, it } from 'vitest';
import { QualityGovernor, qualityProfile } from '../src/viewport/quality';

const frames = (q: QualityGovernor, ms: number, n: number) => { for (let i = 0; i < n; i++) q.sample(ms); };

describe('adaptive interaction quality', () => {
  it('stays sharp and at full detail while frames hold 60 fps', () => {
    const q = new QualityGovernor(2);
    q.start();
    frames(q, 16.7, 200);
    expect(q.pixelRatio).toBe(2);
    expect(q.lowDetail).toBe(false);
  });

  it('steps down gently on slow frames, never below the floor, and recovers', () => {
    const q = new QualityGovernor(1);
    q.start();
    frames(q, 30, 8);
    expect(q.pixelRatio).toBeCloseTo(0.85);
    expect(q.lowDetail).toBe(true);
    frames(q, 30, 200);
    expect(q.pixelRatio).toBe(0.75);
    frames(q, 10, 200);
    expect(q.pixelRatio).toBe(1);
  });

  it('floors at 60% of a high-density screen', () => {
    const q = new QualityGovernor(2);
    q.start(); frames(q, 50, 400);
    expect(q.pixelRatio).toBeCloseTo(1.2);
  });

  it('starts every gesture sharp again', () => {
    const q = new QualityGovernor(1);
    q.start(); frames(q, 40, 40);
    q.start();
    expect(q.pixelRatio).toBe(1);
    expect(q.lowDetail).toBe(false);
  });

  it('ignores one slow frame in an otherwise smooth window', () => {
    const q = new QualityGovernor(1);
    q.start(); q.sample(60); frames(q, 16.7, 7);
    expect(q.pixelRatio).toBe(1);
  });
});

describe('viewport quality setting', () => {
  it('maps Auto, High and Battery to resolution, adaptivity and detail', () => {
    expect(qualityProfile('auto', 2.5)).toEqual({ pixelRatio: 2, adaptive: true, detail: 1 });
    expect(qualityProfile('high', 2.5)).toEqual({ pixelRatio: 2.5, adaptive: false, detail: 2 });
    expect(qualityProfile('battery', 2.5)).toEqual({ pixelRatio: 1, adaptive: true, detail: 0.5 });
    expect(qualityProfile('high', 0).pixelRatio).toBe(1);
  });
});
