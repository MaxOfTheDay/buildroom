import { describe, expect, it } from 'vitest';
import { offerPersist, persistPrompts, storageNote } from '../src/app/storage';

describe('browser storage', () => {
  it('asks Firefox only from a click (it prompts); the others decide silently', () => {
    expect(persistPrompts('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(true);
    expect(persistPrompts('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15')).toBe(false);
    expect(persistPrompts('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36 Edg/143.0')).toBe(false);
  });
  it('offers "Keep builds" only where it prompts and was not granted', () => {
    expect(offerPersist({ persisted: true })).toBe(false);
    expect(offerPersist({})).toBe(false); // unknown yet: say nothing
  });
  it('says nothing below 80%, notes from 80%, warns from 95%', () => {
    expect(storageNote({})).toBeUndefined();
    expect(storageNote({ fraction: 0.79 })).toBeUndefined();
    expect(storageNote({ fraction: 0.84 })).toEqual({ text: 'Browser storage 84% full. Save big builds as files.', warn: false });
    expect(storageNote({ fraction: 0.97 })?.warn).toBe(true);
  });
});
