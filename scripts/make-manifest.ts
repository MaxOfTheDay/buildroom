/**
 * Writes the file types the installed app opens (`file_handlers`) into public/manifest.webmanifest from the
 * format registry (src/io/formats.ts). `npm run manifest`; test/manifest.test.ts fails when it is out of date.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileHandlers } from '../src/io/formats';

const path = 'public/manifest.webmanifest';
const manifest = JSON.parse(readFileSync(path, 'utf8'));
manifest.file_handlers = fileHandlers();
manifest.launch_handler = { client_mode: ['focus-existing', 'auto'] };
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
console.log(`${path}: ${manifest.file_handlers.map((h: { name: string; accept: Record<string, string[]> }) => `${h.name} (${Object.values(h.accept).flat().length} extensions)`).join(', ')}`);
