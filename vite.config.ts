import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { licenceCollector, licences } from './scripts/licences/vite-plugin';

/** Shown in About Buildroom (src/app/AboutDialog.tsx). CI sets GITHUB_SHA; local builds ask git. */
function buildInfo() {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let commit = process.env.GITHUB_SHA ?? '';
  if (!commit) try { commit = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a checkout */ }
  const built = new Date().toISOString();
  return { version, commit: commit.slice(0, 7), date: built.slice(0, 10), built };
}
const BUILD = buildInfo();

/** `version.json` beside index.html: open windows compare it with their own stamp to notice a new deploy (src/app/updates.ts). */
const versionFile = (): Plugin => ({
  name: 'buildroom-version-json',
  apply: 'build',
  generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit: BUILD.commit, built: BUILD.built }) }); },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), licences(), versionFile()],
  base: './',
  define: { __BUILD_INFO__: JSON.stringify(BUILD) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  worker: { format: 'es', plugins: () => [licenceCollector()] },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
