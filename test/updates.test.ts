import { describe, expect, it, beforeEach } from 'vitest';
import { BUILD_INFO } from '../src/app/about';
import { checkForUpdate, isNewer, reloadBlocker, updateStore, type ReloadContext } from '../src/app/updates';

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
});
