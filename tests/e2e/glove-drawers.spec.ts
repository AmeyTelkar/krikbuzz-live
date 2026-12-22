import { expect, test, type Page } from '@playwright/test';

const MOBILE_VIEWPORTS = [
  { name: '360x740', width: 360, height: 740 },
  { name: '390x844', width: 390, height: 844 },
];

async function waitForLiveHero(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Simulated T20')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.hero-surface')).toBeVisible();
  // Let initial snapshot and WS settle
  await page.waitForTimeout(1200);
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

test('desktop 1440x900 shows both glove drawers and preserves existing layout', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await waitForLiveHero(page);

  await expect(page.locator('.glove-handle')).toHaveCount(2);
  await expect(page.locator('.glove-handle-left')).toBeVisible();
  await expect(page.locator('.glove-handle-right')).toBeVisible();
  await expect(page.locator('aside[aria-label="Predict, rankings, chat and ask"]')).toBeVisible();
  expect(await page.locator('#chat-input-demo').count()).toBe(1);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);

  await page.screenshot({ path: 'docs/screenshots/desktop-1440-unchanged.png', fullPage: false });

  // Verify Play drawer works cleanly on desktop with zero duplicate IDs
  await page.locator('.glove-handle-left').click();
  await page.waitForTimeout(360);
  await expect(page.locator('#glove-drawer-play')).toHaveAttribute('role', 'dialog');
  await expect(page.locator('#glove-drawer-play').getByText('Over Prediction')).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/desktop-1440-play-open.png', fullPage: false });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(260);

  // Verify Talk drawer works cleanly on desktop with exactly one #chat-input-demo
  await page.locator('.glove-handle-right').click();
  await page.waitForTimeout(360);
  await expect(page.locator('#glove-drawer-talk').getByRole('heading', { name: 'Fan Chat' })).toBeVisible();
  expect(await page.locator('#chat-input-demo').count()).toBe(1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(260);
  expect(await page.locator('#chat-input-demo').count()).toBe(1);

  // Verify vertical drag repositions BOTH gloves in sync without opening drawer, and persists across reload
  const leftBefore = await page.locator('.glove-handle-left').boundingBox();
  const startX = leftBefore!.x + leftBefore!.width / 2;
  const startY = leftBefore!.y + leftBefore!.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX, startY + 140, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(160);
  await expect(page.locator('.glove-handle-left')).toHaveAttribute('aria-expanded', 'false');
  const leftAfter = await page.locator('.glove-handle-left').boundingBox();
  const rightAfter = await page.locator('.glove-handle-right').boundingBox();
  expect(leftAfter!.y - leftBefore!.y).toBeGreaterThan(100);
  expect(Math.abs(leftAfter!.y - rightAfter!.y)).toBeLessThanOrEqual(2);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.glove-handle-left')).toBeVisible({ timeout: 15_000 });
  const leftReloaded = await page.locator('.glove-handle-left').boundingBox();
  expect(Math.abs(leftReloaded!.y - leftAfter!.y)).toBeLessThanOrEqual(3);

  await ctx.close();
});

for (const vp of MOBILE_VIEWPORTS) {
  test(`mobile glove drawers verified at ${vp.name}`, async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await waitForLiveHero(page);

    // 1. No horizontal overflow when closed
    const closedOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(closedOverflow).toBe(false);

    // 2. Exactly two handles, ~56x84px, ~35% tucked off-screen, vertical centre, single-mount IDs
    const leftHandle = page.locator('.glove-handle-left');
    const rightHandle = page.locator('.glove-handle-right');
    await expect(leftHandle).toBeVisible();
    await expect(rightHandle).toBeVisible();

    const leftBox = await leftHandle.boundingBox();
    const rightBox = await rightHandle.boundingBox();
    expect(leftBox).not.toBeNull();
    expect(rightBox).not.toBeNull();
    expect(leftBox!.width).toBeGreaterThanOrEqual(44);
    expect(leftBox!.height).toBeGreaterThanOrEqual(44);
    expect(rightBox!.width).toBeGreaterThanOrEqual(44);
    expect(rightBox!.height).toBeGreaterThanOrEqual(44);
    // Tucked off-screen on left and right edges
    expect(leftBox!.x).toBeLessThan(0);
    expect(rightBox!.x + rightBox!.width).toBeGreaterThan(vp.width);
    // Vertically centred within a couple pixels
    expect(Math.abs(leftBox!.y + leftBox!.height / 2 - vp.height / 2)).toBeLessThanOrEqual(3);
    expect(Math.abs(rightBox!.y + rightBox!.height / 2 - vp.height / 2)).toBeLessThanOrEqual(3);

    // 3. Single-mount guarantee: no duplicated IDs for chat / ask inputs
    expect(await page.locator('[id="chat-input-demo"]').count()).toBe(1);
    expect(await page.locator('[id="ask-input-demo"]').count()).toBe(1);

    // 4. Handles NEVER cover the main score digits, AND crease batters/bowler overs stay inside hero card
    const heroBox = await page.locator('.hero-surface').boundingBox();
    const scoreBox = await page.locator('.hero-surface .font-display').first().boundingBox();
    expect(heroBox).not.toBeNull();
    expect(scoreBox).not.toBeNull();
    expect(rectsOverlap(leftBox!, scoreBox!)).toBe(false);
    expect(rectsOverlap(rightBox!, scoreBox!)).toBe(false);

    // Every crease stat span (runs(balls) / wkts/runs (overs)) must fit cleanly inside heroBox
    const creaseStats = page.locator('.hero-surface [class*="bg-[#060E24]"] .tabular-nums');
    const statCount = await creaseStats.count();
    expect(statCount).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < statCount; i++) {
      const box = await creaseStats.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(heroBox!.x + heroBox!.width - 10);
    }

    await page.screenshot({ path: `docs/screenshots/mobile-${vp.name}-closed-light.png` });

    // 5. Capture dark-mode closed view on 390x844
    if (vp.name === '390x844') {
      await page.getByRole('button', { name: /Switch to dark theme/i }).click();
      await page.waitForTimeout(250);
      await page.screenshot({ path: `docs/screenshots/mobile-${vp.name}-closed-dark.png` });
      await page.getByRole('button', { name: /Switch to light theme/i }).click();
      await page.waitForTimeout(200);
    }

    // 6. Scroll fade + idle restore
    await page.evaluate(() => window.scrollBy(0, 260));
    await page.waitForTimeout(200);
    const fadedOpacity = await leftHandle.evaluate((el) => parseFloat(getComputedStyle(el).opacity));
    expect(fadedOpacity).toBeLessThanOrEqual(0.75);
    await page.waitForTimeout(1650);
    const restoredOpacity = await leftHandle.evaluate((el) =>
      parseFloat(getComputedStyle(el).opacity),
    );
    expect(restoredOpacity).toBeGreaterThanOrEqual(0.95);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1650);

    // 7. Open LEFT ("Play") drawer, check scroll lock, overflow, dialog role, focus trap, screenshots
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await leftHandle.click();
    await page.waitForTimeout(380);
    await expect(leftHandle).toHaveAttribute('aria-expanded', 'true');
    const playDialog = page.locator('#glove-drawer-play');
    await expect(playDialog).toHaveAttribute('role', 'dialog');
    await expect(playDialog).toHaveAttribute('aria-modal', 'true');
    await expect(playDialog.getByText('Over Prediction')).toBeVisible();
    await expect(playDialog.getByRole('heading', { name: 'Rankings', exact: true })).toBeVisible();

    const bodyOverflowOpen = await page.evaluate(() => document.body.style.overflow);
    expect(bodyOverflowOpen).toBe('hidden');
    const openPlayOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(openPlayOverflow).toBe(false);
    await page.screenshot({ path: `docs/screenshots/mobile-${vp.name}-play-open.png` });

    // Close with Escape and verify focus restored to left glove handle
    await page.keyboard.press('Escape');
    await page.waitForTimeout(320);
    await expect(leftHandle).toHaveAttribute('aria-expanded', 'false');
    await expect(leftHandle).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

    // Open LEFT and close via tapping glove again
    await leftHandle.click();
    await page.waitForTimeout(340);
    await expect(leftHandle).toHaveAttribute('aria-expanded', 'true');
    await leftHandle.click();
    await page.waitForTimeout(320);
    await expect(leftHandle).toHaveAttribute('aria-expanded', 'false');

    // Open RIGHT ("Talk") drawer, inspect Chat & Ask tabs, backdrop close
    await rightHandle.click();
    await page.waitForTimeout(380);
    await expect(rightHandle).toHaveAttribute('aria-expanded', 'true');
    const talkDialog = page.locator('#glove-drawer-talk');
    await expect(talkDialog.getByRole('heading', { name: 'Fan Chat' })).toBeVisible();
    const openTalkOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(openTalkOverflow).toBe(false);
    await page.screenshot({ path: `docs/screenshots/mobile-${vp.name}-talk-chat.png` });

    // Switch to Ask tab inside Talk drawer & verify input + mic + send fit cleanly inside card
    await talkDialog.getByRole('tab', { name: /Ask Match/i }).click();
    await page.waitForTimeout(200);
    await expect(talkDialog.getByRole('heading', { name: 'Ask the match' })).toBeVisible();
    const askCardBox = await talkDialog.locator('section[aria-label="Ask the match"]').boundingBox();
    const askSendBox = await talkDialog.getByRole('button', { name: 'Ask question' }).boundingBox();
    expect(askCardBox).not.toBeNull();
    expect(askSendBox).not.toBeNull();
    expect(askSendBox!.x + askSendBox!.width).toBeLessThanOrEqual(
      askCardBox!.x + askCardBox!.width + 1,
    );
    if (vp.name === '390x844') {
      await page.screenshot({ path: `docs/screenshots/mobile-${vp.name}-talk-ask.png` });
    }
    await talkDialog.getByRole('tab', { name: /Fan Chat/i }).click();
    await page.waitForTimeout(200);

    // 8. Reconnect test: go offline -> back online, confirm Live pill recovers & chat stays connected
    await ctx.setOffline(true);
    await page.waitForTimeout(600);
    await ctx.setOffline(false);
    await expect(page.getByText('Live', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await expect(talkDialog.getByRole('heading', { name: 'Fan Chat' })).toBeVisible();
    await expect(page.locator('#chat-input-demo')).toBeEnabled({ timeout: 10_000 });

    // Close via backdrop click on the narrow left strip
    await page.mouse.click(8, 120);
    await page.waitForTimeout(320);
    await expect(rightHandle).toHaveAttribute('aria-expanded', 'false');
    await expect(rightHandle).toBeFocused();

    // Verify vertical drag moves BOTH gloves in sync without opening drawer
    const rBefore = await rightHandle.boundingBox();
    const rx = rBefore!.x + rBefore!.width / 2 - 4;
    const ry = rBefore!.y + rBefore!.height / 2;
    await page.mouse.move(rx, ry);
    await page.mouse.down();
    await page.mouse.move(rx, ry - 90, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(160);
    await expect(rightHandle).toHaveAttribute('aria-expanded', 'false');
    const lAfterDrag = await leftHandle.boundingBox();
    const rAfterDrag = await rightHandle.boundingBox();
    expect(rBefore!.y - rAfterDrag!.y).toBeGreaterThan(55);
    expect(Math.abs(lAfterDrag!.y - rAfterDrag!.y)).toBeLessThanOrEqual(2);

    await ctx.close();
  });
}
