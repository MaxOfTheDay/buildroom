/** One active tool: Move, then Scale part (R): only Scale is checked and the gizmo hides; Esc brings Move back. Section stays an independent toggle. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  await q(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  const checked = () => page.locator('.vp-tools [aria-checked="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const gizmo = () => q<string>(`window.__buildroom.interaction().mode`);
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('w');
  await page.waitForTimeout(150);
  const move = { checked: await checked(), gizmo: await gizmo() };
  await page.keyboard.press('s');                       // Section on: a view state, not a tool
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('r');
  await page.waitForTimeout(300);
  const scale = { checked: await checked(), gizmo: await gizmo(), section: await page.getByRole('button', { name: 'Section view' }).getAttribute('aria-pressed') };
  await page.locator('.vp-tools').screenshot({ path: '/tmp/b2/one-tool-strip.png' });
  await page.locator('.viewport').screenshot({ path: '/tmp/b2/one-tool.png' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const back = { checked: await checked(), gizmo: await gizmo() };
  const ok = JSON.stringify(move) === JSON.stringify({ checked: ['Move'], gizmo: 'translate' })
    && JSON.stringify(scale.checked) === JSON.stringify(['Scale part']) && scale.gizmo === 'select' && scale.section === 'true'
    && JSON.stringify(back) === JSON.stringify({ checked: ['Move'], gizmo: 'translate' });
  if (!ok) throw new Error(`one active tool: ${JSON.stringify({ move, scale, back })}`);
  return { move, scale, back };
}
