import { describe, expect, it, beforeEach } from 'vitest';
import { BUILD_INFO } from '../src/app/about';
import { checkForUpdate, isNewer, quietFor, reloadBlocker, updateStore, MAX_DEFER_MS, SETTLE_MS, type ReloadContext } from '../src/app/updates';

const ctx = (o: Partial<ReloadContext> = {}): ReloadContext => ({ commandsRunning: false, dragging: false, autosave: 'saved', hasParts: true, ...o });
const answer = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

describe('new version check', () => {
  beforeEach(() => updateStore.setState({ available: false, stale: false, reloading: undefined, stopped: undefined, open: false }));

  it('compares commits, and only falls back to the build time without them', () => {
    expect(isNewer({ commit: 'abc1234', built: '1' }, { commit: 'abc1234', built: '2' })).toBe(false); // rebuild of the same commit
    expect(isNewer({ commit: 'abc1234', built: '1' }, { commit: 'def5678', built: '1' })).toBe(true);
    expect(isNewer({ commit: '', built: '1' }, { commit: '', built: '2' })).toBe(true);
    expect(isNewer({ commit: '', built: '1' }, { commit: '', built: '' })).toBe(false);
  });

  it('marks a newer deploy as available', async () => {
    expect(await checkForUpdate(answer({ commit: BUILD_INFO.commit ? 'zzzzzzz' : '', built: 'later' }))).toBe(true);
    expect(updateStore.getState().available).toBe(true);
  });

  it('stays quiet for the same version, a missing file, a bad answer or no network', async () => {
    expect(await checkForUpdate(answer({ commit: BUILD_INFO.commit, built: BUILD_INFO.built }))).toBe(false);
    expect(await checkForUpdate(answer({}, false))).toBe(false);
    expect(await checkForUpdate(answer('<html>'))).toBe(false);
    expect(await checkForUpdate((async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBe(false);
    expect(updateStore.getState().available).toBe(false);
  });
});

describe('when a reload is safe', () => {
  it('reloads right away when autosave has the build', () => {
    expect(reloadBlocker(ctx())).toBeUndefined();
    expect(reloadBlocker(ctx({ hasParts: false, autosave: 'other-tab' }))).toBeUndefined(); // nothing to lose
  });

  it('waits for running steps, drags and saves', () => {
    expect(reloadBlocker(ctx({ commandsRunning: true }))?.kind).toBe('wait');
    expect(reloadBlocker(ctx({ dragging: true }))?.kind).toBe('wait');
    expect(reloadBlocker(ctx({ autosave: 'saving' }))?.kind).toBe('wait');
    expect(reloadBlocker(ctx({ autosave: 'starting' }))?.kind).toBe('wait');
  });

  it('asks for a file save when the build is not kept', () => {
    for (const autosave of ['other-tab', 'error', 'off'] as const) expect(reloadBlocker(ctx({ autosave }))?.kind).toBe('save');
  });

  it('keeps quiet about a deploy until it has settled, so a burst of merges is one notice', async () => {
    const fresh = { commit: 'yyyyyyy', built: new Date().toISOString() };
    expect(await checkForUpdate(answer(fresh))).toBe(BUILD_INFO.commit ? false : true);
    if (BUILD_INFO.commit) expect(updateStore.getState().available).toBe(false);
    expect(await checkForUpdate(answer(fresh), { settleMs: 0 })).toBe(true);
  });
});

describe('settling', () => {
  const t0 = Date.parse('2026-12-06T12:00:00Z');
  const at = (min: number) => t0 + min * 60_000;
  const live = (builtMin: number) => ({ commit: 'abc', built: new Date(at(builtMin)).toISOString() });

  it('waits until the build is ten minutes old', () => {
    expect(quietFor(live(0), at(1), at(1))).toBe(9 * 60_000);
    expect(quietFor(live(0), at(1), at(10))).toBe(0);
    expect(quietFor(live(-30), at(0), at(0))).toBe(0); // an old deploy shows at once
  });

  it('never waits past the limit while deploys keep coming', () => {
    // first saw a newer version at 0; every later check finds a deploy that is only a minute old
    expect(quietFor(live(28), at(0), at(29))).toBe(60_000);
    expect(quietFor(live(29), at(0), at(30))).toBe(0);
    expect(MAX_DEFER_MS).toBeGreaterThan(SETTLE_MS);
  });

  it('does not trust a clock that disagrees with the server for longer than the settle time', () => {
    expect(quietFor(live(120), at(0), at(0))).toBe(SETTLE_MS); // server stamp far in our future
    expect(quietFor({ commit: 'abc', built: 'garbage' }, at(0), at(0))).toBe(0);
  });
});

