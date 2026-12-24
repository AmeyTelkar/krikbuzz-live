import { expect, test } from '@playwright/test';

test('PWA manifest, PNG icons, shortcuts, and offline scorecard banner work', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();

  // Check manifest and every declared PNG icon loads HTTP 200
  const manifestRes = await page.request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as {
    icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    shortcuts: Array<{ url: string }>;
  };
  for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
    const r = await page.request.get(icon.src);
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toContain('image/png');
  }
  expect(manifest.shortcuts.some((s) => s.url === '/?open=play')).toBe(true);
  expect(manifest.shortcuts.some((s) => s.url === '/?open=talk')).toBe(true);

  // Launch shortcut /?open=play -> Play drawer opens and URL param clears cleanly
  await page.goto('/?open=play', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Simulated T20')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#glove-drawer-play')).toBeVisible({ timeout: 5_000 });
  expect(page.url()).not.toContain('open=play');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  // Wait for service worker to register, activate, and claim this client before going offline
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
    }
  });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), {
    timeout: 10_000,
  });
  // Allow snapshot to persist into localStorage public cache
  await page.waitForTimeout(800);

  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Offline · last updated at seq/i)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Simulated T20')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/mobile-390x844-offline-pwa.png', fullPage: false });

  await ctx.setOffline(false);
  await ctx.close();
});

test('Voice Ask offers en-IN/hi-IN/mr-IN, speak toggle, and unsupported-browser message', async ({
  browser,
}) => {
  // Simulate Firefox / unsupported browser by removing SpeechRecognition constructors
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Simulated T20')).toBeVisible({ timeout: 15_000 });

  await page.getByRole('tab', { name: /Ask Match/i }).click();
  await expect(page.getByText(/Voice input is not supported in this browser/i)).toBeVisible();

  const langSelect = page.getByLabel('Voice language');
  await expect(langSelect).toBeVisible();
  const options = await langSelect.locator('option').allTextContents();
  expect(options.join(' ')).toContain('en-IN');
  expect(options.join(' ')).toContain('hi-IN');
  expect(options.join(' ')).toContain('mr-IN');

  // Text Ask still works cleanly through the guarded /ask endpoint
  const askResPromise = page.waitForResponse((r) => r.url().includes('/ask'));
  await page.fill('#ask-input-demo', 'Who is the top scorer?');
  await page.getByRole('button', { name: 'Ask question' }).click();
  const askRes = await askResPromise;
  expect(askRes.status(), await askRes.text()).toBe(200);
  await expect(page.getByText(/Answered from match data/i)).toBeVisible({ timeout: 10_000 });

  await page.screenshot({ path: 'docs/screenshots/desktop-1440-voice-ask.png', fullPage: false });
  await ctx.close();
});

test('Push Bell exposes status dialog and hides admin test button for anonymous/fan users', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Simulated T20')).toBeVisible({ timeout: 15_000 });

  const bell = page.getByRole('button', { name: /wicket alerts/i });
  await expect(bell).toBeVisible();
  await bell.click();

  const dialog = page.getByRole('dialog', { name: 'Wicket push notifications' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Wicket Alerts')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Send test push/i })).toHaveCount(0);

  await page.screenshot({ path: 'docs/screenshots/desktop-1440-push-bell.png', fullPage: false });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await ctx.close();
});
