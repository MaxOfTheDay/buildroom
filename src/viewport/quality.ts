/**
 * Adaptive quality while the user interacts (SPIKES.md §1). Sharp by default: resolution and
 * detail drop only when measured frames are actually over budget, in small steps, never below a
 * gentle floor, and both come back at rest. Pure, so it is unit-tested without a GPU.
 */
export const FRAME_BUDGET_MS = 16.7;
/** Frames averaged before a decision; the window restarts after each change. */
const WINDOW = 8;
/** Slow = median frame above budget × this (≈ below 48 fps). */
const SLOW = 1.25;
/** Fast enough to step back up: median frame below budget × this. */
const FAST = 0.85;
const STEP_DOWN = 0.85;
const STEP_UP = 1.15;

/** What the viewport quality setting means (Settings → Viewport). */
export interface QualityProfile {
  /** Pixel ratio at rest, and the most the governor may use. */
  pixelRatio: number;
  /** Drop resolution and detail while interacting when frames are slow. */
  adaptive: boolean;
  /** Multiplies each part's size on screen when picking its LOD level: > 1 keeps full detail longer. */
  detail: number;
}

/**
 * Auto: sharp up to 2× pixels, adaptive (SPIKES.md §1). High: full device resolution up to 3×, finer LOD,
 * never lowered while moving. Battery: 1× pixels, coarser LOD, adaptive: fewer pixels and triangles per frame.
 */
export function qualityProfile(q: 'auto' | 'high' | 'battery', devicePixelRatio: number): QualityProfile {
  const dpr = devicePixelRatio || 1;
  if (q === 'high') return { pixelRatio: Math.min(dpr, 3), adaptive: false, detail: 2 };
  if (q === 'battery') return { pixelRatio: Math.min(dpr, 1), adaptive: true, detail: 0.5 };
  return { pixelRatio: Math.min(dpr, 2), adaptive: true, detail: 1 };
}

export class QualityGovernor {
  /** Lowest pixel ratio it will use: 60% of the device ratio, never below 0.75. */
  readonly floor: number;
  private ratio: number;
  private window: number[] = [];
  private slow = false;

  constructor(readonly base: number) {
    this.floor = Math.min(base, Math.max(0.75, base * 0.6));
    this.ratio = base;
  }

  get pixelRatio() { return this.ratio; }
  /** True once this gesture had slow frames: only then do parts drop to coarser detail. */
  get lowDetail() { return this.slow; }

  /** A gesture starts at full quality; it only drops if its own frames are slow. */
  start() { this.ratio = this.base; this.window = []; this.slow = false; }

  /** One frame-to-frame time while interacting. Returns true when the pixel ratio changed. */
  sample(dtMs: number): boolean {
    this.window.push(dtMs);
    if (this.window.length < WINDOW) return false;
    // median, so one hitch (a garbage collection, a shader compile) does not cost sharpness
    const sorted = [...this.window].sort((a, b) => a - b);
    const avg = sorted[sorted.length >> 1];
    this.window = [];
    let r = this.ratio;
    if (avg > FRAME_BUDGET_MS * SLOW) {
      this.slow = true;
      r = Math.max(this.floor, r * STEP_DOWN);
    } else if (avg < FRAME_BUDGET_MS * FAST && r < this.base) {
      r = Math.min(this.base, r * STEP_UP);
    }
    if (Math.abs(r - this.ratio) < 1e-3) return false;
    this.ratio = r;
    return true;
  }

  /** Average fps of the last full window, for the stats overlay. */
  static fps(dts: number[]) { return dts.length ? 1000 / (dts.reduce((a, b) => a + b, 0) / dts.length) : 0; }
}
