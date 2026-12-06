import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXTENSION_MIME, FORMATS, fileHandlers } from '../src/io/formats';

const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));

describe('web app manifest', () => {
  it('opens every format the importer reads, from the format registry (run npm run manifest after adding one)', () => {
    expect(manifest.file_handlers).toEqual(fileHandlers());
  });
  it('gives every extension a MIME type', () => {
    for (const f of FORMATS) for (const e of f.extensions) expect(EXTENSION_MIME[e], e).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/);
  });
  it('sends system launches to an open window', () => {
    expect(manifest.launch_handler).toEqual({ client_mode: ['focus-existing', 'auto'] });
  });
  it('keeps actions inside the scope', () => {
    for (const h of manifest.file_handlers) expect(h.action).toBe(manifest.scope);
  });
});
