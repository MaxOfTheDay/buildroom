import { describe, expect, it, vi, afterEach } from 'vitest';
import { switchWorker, SWITCH_LIMITS, type SwitchStep } from '../src/app/sw';

/** A fake ServiceWorker: a state and statechange listeners; `onMessage` decides what a message does. */
class FakeWorker extends EventTarget {
  constructor(public state: ServiceWorkerState, private onMessage: (w: FakeWorker, m: unknown) => void = () => {}) { super(); }
  postMessage(m: unknown) { this.onMessage(this, m); }
  go(state: ServiceWorkerState) { this.state = state; this.dispatchEvent(new Event('statechange')); }
}
const activatesOnSkip = (w: FakeWorker, m: unknown) => {
  if ((m as { type?: string }).type === 'SKIP_WAITING') setTimeout(() => { w.go('activating'); w.go('activated'); }, 10);
};
const reg = (o: Partial<{ waiting: FakeWorker; installing: FakeWorker; update: () => Promise<void> }>) =>
  ({ waiting: null, installing: null, update: async () => {}, ...o }) as unknown as ServiceWorkerRegistration;

afterEach(() => vi.useRealTimers());

describe('switching to the new version', () => {
  it('lets the waiting worker take over and returns once it has activated, controlled page or not', async () => {
    const w = new FakeWorker('installed', activatesOnSkip);
    const steps: SwitchStep[] = [];
    await switchWorker(reg({ waiting: w }), (s) => steps.push(s));
    expect(w.state).toBe('activated');
    expect(steps).toEqual(['download', 'switch']);
  });

  it('takes the newest worker when a later deploy replaces the one that was waiting', async () => {
    const old = new FakeWorker('installed', activatesOnSkip);
    const newest = new FakeWorker('installing', activatesOnSkip);
    const r = reg({ waiting: old });
    (r as unknown as { update: () => Promise<void> }).update = async () => {
      Object.assign(r, { installing: newest });
      setTimeout(() => { newest.go('installed'); old.go('redundant'); Object.assign(r, { installing: null, waiting: newest }); }, 10);
    };
    await switchWorker(r);
    expect(newest.state).toBe('activated');
    expect(old.state).toBe('redundant');
  });

  it('never hangs: a worker that ignores the message, an update that never answers or an install that never ends', async () => {
    vi.useFakeTimers();
    const deaf = new FakeWorker('installed');
    const stuck = new FakeWorker('installing');
    const done = vi.fn();
    void switchWorker(reg({ waiting: deaf, installing: stuck, update: () => new Promise(() => {}) })).then(done);
    await vi.advanceTimersByTimeAsync(SWITCH_LIMITS.check + SWITCH_LIMITS.install + SWITCH_LIMITS.activate + 10);
    expect(done).toHaveBeenCalled();
  });

  it('does nothing without a worker', async () => {
    const steps: SwitchStep[] = [];
    await switchWorker(undefined, (s) => steps.push(s));
    expect(steps).toEqual([]);
  });
});
