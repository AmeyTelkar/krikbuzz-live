import { expect, test } from '@playwright/test';

test('live root screen loads without auth and has no horizontal overflow', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByText('Simulated T20')).toBeVisible();
  await expect(page.getByRole('link', { name: /Krikbuzz Live/i })).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);

  await page.screenshot({
    path: `docs/screenshots/${testInfo.project.name}-live.png`,
    fullPage: false,
  });
});

test('matches page renders simulated fixture filters', async ({ page }) => {
  await page.goto('/matches');
  await expect(page.getByRole('heading', { name: 'Matches' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Live' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Results' })).toBeVisible();
});
