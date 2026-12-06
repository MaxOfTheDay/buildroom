/**
 * Journey fixes (review "Buildroom journey review", do-first list): no false rail ticks and no stage counts, Set
 * units asks at the button without selecting, one Nest all button in Place, a tool survives a move between edit
 * stages and its preview ends with it, a selected part slides on a plain drag in Select mode, Export holds the checks
 * and "Download anyway", and machine details are a dialog. Runs on the sample build (no --drop).
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const r: Record<string, unknown> = {};
  const settle = () => page.waitForFunction(`(() => { const s = window.__buildroom.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; })()`, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  const applyPreview = async () => {
    await page.waitForFunction(`(() => { const t = document.querySelector('.preview-bar')?.textContent ?? ''; return t && !/Preparing/.test(t); })()`, null, { timeout: 60000 });
    await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
    await page.waitForFunction(`!document.querySelector('.preview-bar')`, null, { timeout: 60000 });
  };
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(window.__buildroom.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await settle();

  // 1. the rail: three stages, marks only where something needs attention, never a tick or a count
  r.railStages = await q<string[]>(`[...document.querySelectorAll('.rail button')].map((b) => b.textContent.trim())`);
  r.threeStages = JSON.stringify(r.railStages) === JSON.stringify(['Inspect', 'Place', 'Export']);
  r.noTicksOrCounts = await q<boolean>(`![...document.querySelectorAll('.rail .rail-mark')].some((m) => /\\d/.test(m.textContent) || m.querySelector('.lucide-check'))`);
  r.inspectHeaderStatesFacts = /^7 parts · 24 copies$/.test(await q<string>(`document.querySelector('.panel-head .status')?.textContent ?? ''`));

  // 2. repair, then Set units asks at the button: sizes per unit, nothing selected
  await page.locator('[data-next-step]').first().click();
  await applyPreview(); await settle();
  const step = page.locator('[data-next-step]').first();
  r.unitsStep = (await step.textContent())?.trim();
  await step.click();
  const items = page.getByRole('menuitem');
  r.unitsChoices = await items.allTextContents();
  r.unitsAskAtButton = (r.unitsChoices as string[]).length === 3 && (r.unitsChoices as string[]).every((t) => /\d.*mm$/.test(t));
  r.unitsSelectNothing = (await q<number>(`window.__buildroom.scene.getState().selection.length`)) === 0;
  await items.filter({ hasText: /^inch/ }).click();
  await settle();
  r.unitsSet = await q<boolean>(`Object.values(window.__buildroom.scene.getState().build.parts).some((p) => p.unitsRead === 'in')`);

  // 3. Place: one Nest all button with a menu; no selection-scoped buttons
  await q(`window.__buildroom.setStage('place')`); await page.waitForTimeout(400);
  const panel = page.locator('aside.panel');
  const placement = panel.locator('section[aria-label=Placement]');
  r.oneAutoNest = (await placement.getByRole('button', { name: /^Nest all \d+$/ }).count()) === 1 && (await placement.getByRole('button', { name: /selected|Arrange/ }).count()) === 0;
  await panel.getByRole('button', { name: 'More ways to arrange' }).click();
  r.arrangeMenu = await page.getByRole('menuitem').allTextContents();
  await page.keyboard.press('Escape');

  // 4. a tool survives a move between edit stages; Export ends it with its preview
  await q(`(() => { const b = window.__buildroom, s = b.scene.getState().build; b.select([Object.values(s.instances).find((i) => s.parts[i.partId].name === 'Christmas tree').id]); })()`);
  await q(`window.__buildroom.setStage('inspect')`); await page.waitForTimeout(300);
  await page.locator('canvas').first().focus(); await page.keyboard.press('c');
  await page.waitForFunction(`window.__buildroom.scene.getState().preview?.commandId === 'parts.cut'`, null, { timeout: 30000 });
  await page.keyboard.press('Alt+2'); await page.waitForTimeout(600);
  r.toolKeptInPlace = (await page.locator('.inspector-head', { hasText: 'Cut' }).count()) === 1 && await q<boolean>(`window.__buildroom.scene.getState().preview?.commandId === 'parts.cut'`);
  await page.keyboard.press('Alt+3'); await page.waitForTimeout(600);
  r.toolEndsInExport = (await page.locator('.inspector-head', { hasText: 'Cut' }).count()) === 0 && await q<boolean>(`!window.__buildroom.scene.getState().preview`) && (await page.locator('.preview-bar').count()) === 0;

  // 5. Select mode: a plain drag on the selected copy slides it (one move in history); elsewhere a drag orbits
  await page.keyboard.press('Alt+1'); await page.waitForTimeout(300);
  await page.keyboard.press('v'); await page.keyboard.press('f'); await page.waitForTimeout(800);
  const at = await q<{ x: number; y: number; before: number[] }>(`(() => {
    const b = window.__buildroom, vp = b.viewport(), s = b.scene.getState(), id = s.selection[0], t = s.build.instances[id].transform;
    const p = [t[12], t[13], t[14] + 20, 1], v = vp.camera.matrixWorldInverse.elements, m = vp.camera.projectionMatrix.elements;
    const mul = (e, a) => [0, 1, 2, 3].map((r) => e[r] * a[0] + e[4 + r] * a[1] + e[8 + r] * a[2] + e[12 + r] * a[3]);
    const c = mul(m, mul(v, p)), rect = vp.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (c[0] / c[3] + 1) / 2 * rect.width, y: rect.top + (1 - c[1] / c[3]) / 2 * rect.height, before: [t[12], t[13]] };
  })()`);
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 40, at.y + 10, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(800);
  const after = await q<number[]>(`(() => { const s = window.__buildroom.scene.getState(), t = s.build.instances[s.selection[0]].transform; return [t[12], t[13]]; })()`);
  r.slidInSelect = Math.hypot(after[0] - at.before[0], after[1] - at.before[1]) > 1;
  r.lastHistory = await q<string>(`(() => { const h = window.__buildroom.scene.getState().historyLabels; return h[h.length - 1]?.commandId; })()`);

  // 6. Export: checks above the files; with an error the downloads say "anyway" (no checkbox, no hop to Validate)
  await q(`window.__buildroom.run('machine.select', { machineId: 'formlabs-fuse-1' })`); await settle();
  await q(`window.__buildroom.setStage('export')`); await page.waitForTimeout(500);
  r.exportHasChecks = (await panel.getByRole('heading', { name: 'Checks' }).count()) === 1;
  r.exportAnyway = (await panel.getByRole('button', { name: /anyway/ }).count()) > 0 && (await panel.getByRole('checkbox').count()) === 0;
  await q(`window.__buildroom.undo()`); await settle();

  // 7. machine details: a dialog from the machine menu
  await page.getByRole('button', { name: /^Machine:/ }).click();
  await page.getByRole('button', { name: /Machine details/ }).click();
  r.machineDialog = (await page.getByRole('dialog').count()) === 1;
  await page.keyboard.press('Escape');
  return r;
}
