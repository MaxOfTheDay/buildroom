import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { licenceCollector, licences } from './scripts/licences/vite-plugin';

/** Shown in About Buildroom (src/app/AboutDialog.tsx). CI sets GITHUB_SHA; local builds ask git. */
function buildInfo() {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
  let commit = process.env.GITHUB_SHA ?? '';
  if (!commit) try { commit = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a checkout */ }
  return { version, commit: commit.slice(0, 7), date: new Date().toISOString().slice(0, 10) };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), licences()],
  base: './',
  define: { __BUILD_INFO__: JSON.stringify(buildInfo()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  worker: { format: 'es', plugins: () => [licenceCollector()] },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
