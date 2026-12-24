import { expect, test } from '@playwright/test';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

test('XSS payloads in chat and Ask render inert as plain text without executing', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const email = `xss-${Date.now()}@krikbuzz.test`;

  try {
    // Monitor any JS execution triggered by XSS payloads
    await page.addInitScript(() => {
      (window as unknown as { __xssFired: number }).__xssFired = 0;
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Simulated T20')).toBeVisible({ timeout: 15_000 });

    // Sign up a disposable test fan via API so we can post real XSS-shaped chat payloads
    const signup = await page.request.post('/api/auth/signup', {
      data: { email, password: 'StrongPassword!123', name: 'XSS Tester' },
    });
    expect(signup.status()).toBe(201);
    const { token } = (await signup.json()) as { token: string };

    const xssScript = '<script>window.__xssFired=1</script>';
    const xssImg = '<img src="x" onerror="window.__xssFired=1">';

    const chatRes1 = await page.request.post('/api/matches/demo/chat', {
      headers: { Authorization: `Bearer ${token}` },
      data: { text: xssScript },
    });
    expect(chatRes1.status()).toBe(201);

    const chatRes2 = await page.request.post('/api/matches/demo/chat', {
      headers: { Authorization: `Bearer ${token}` },
      data: { text: xssImg },
    });
    expect(chatRes2.status()).toBe(201);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText(xssScript).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(xssImg).first()).toBeVisible();

    // Zero injected <img> tags with onerror inside chat, and __xssFired stayed 0
    const xssFired = await page.evaluate(() => (window as unknown as { __xssFired: number }).__xssFired);
    expect(xssFired).toBe(0);
    expect(await page.locator('section[aria-label="Fan chat"] img').count()).toBe(0);
    expect(await page.locator('section[aria-label="Fan chat"] script').count()).toBe(0);

    // Ask panel renders XSS question inertly as text
    await page.getByRole('tab', { name: /Ask Match/i }).click();
    await page.locator('#ask-input-demo').fill(xssImg);
    await page.getByRole('button', { name: 'Ask question' }).click();
    await expect(page.locator('section[aria-label="Ask the match"]').getByText(xssImg)).toBeVisible({
      timeout: 10_000,
    });
    expect(await page.locator('section[aria-label="Ask the match"] img').count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __xssFired: number }).__xssFired)).toBe(0);
  } finally {
    await ctx.close();
    // Clean up this test run's disposable user & chat messages when running locally with DB access
    const dbUrl = process.env.DATABASE_URL;
    if (dbUrl) {
      const client = new pg.Client({ connectionString: dbUrl });
      try {
        await client.connect();
        await client.query(
          'DELETE FROM chat_messages WHERE user_id IN (SELECT id FROM users WHERE email = $1)',
          [email],
        );
        await client.query('DELETE FROM users WHERE email = $1', [email]);
      } catch {
        // non-fatal when targeting a remote BASE_URL without DB access
      } finally {
        await client.end().catch(() => {});
      }
    }
  }
});
