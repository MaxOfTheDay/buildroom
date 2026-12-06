/**
 * Status marks answer both questions (design-system rule 14): hover says what the issue is, click shows it.
 * Adds the sample build, then checks every parts-list mark is a button with a tooltip and that a click
 * selects the part and focuses its issue.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add sample build' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.parts-col-list [data-slot=severity-mark]').length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  // no bare status icon in the list: each one sits in a mark
  out.everyIconIsAMark = await page.evaluate(() => [...document.querySelectorAll('.parts-col-list [data-slot=severity-icon]')].every((e) => e.closest('[data-slot=severity-mark]')));
  const mark = page.locator('.parts-col-list [data-slot=severity-mark]').first();
  const partName = await mark.locator('xpath=ancestor::li').locator('button.name').getAttribute('aria-label');
  await mark.hover();
  await page.waitForTimeout(600);
  const tip = await page.evaluate(() => document.querySelector('[data-slot=tooltip-content]')?.textContent ?? '');
  const messages = await page.evaluate(() => (window as any).__buildroom.issues.getState().issues.map((i: any) => (i.detail ? `${i.title}: ${i.detail}` : i.title)));
  out.tooltipNamesTheIssue = messages.some((m: string) => tip.startsWith(m));
  await mark.click();
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => {
    const b = (window as any).__buildroom; const s = b.scene.getState(); const iss = b.issues.getState();
    const f = iss.issues.find((i: any) => i.id === iss.focused);
    return { selectedParts: [...new Set(s.selection.map((id: string) => s.build.instances[id]?.partId))], focusedPart: f?.partId, names: Object.fromEntries(Object.values(s.build.parts).map((p: any) => [p.id, p.name])) };
  });
  out.clickFocusesIssue = !!st.focusedPart;
  out.clickSelectsThePart = st.selectedParts.length === 1 && st.selectedParts[0] === st.focusedPart;
  out.part = partName;
  // the part's checks are links too: no separate Show button, clicking the note shows that issue
  out.noShowButtons = await page.getByRole('button', { name: /^Show( on part)?$/ }).count() === 0;
  const note = page.locator('.part-attention [data-slot=issue-row]').first();
  out.checksAreLinks = await note.count() === 1;
  await page.evaluate(() => (window as any).__buildroom.issues.setState({ focused: undefined }));
  await note.click({ position: { x: 40, y: 10 } });
  await page.waitForTimeout(300);
  out.noteClickFocuses = !!(await page.evaluate(() => (window as any).__buildroom.issues.getState().focused));
  return out;
}
