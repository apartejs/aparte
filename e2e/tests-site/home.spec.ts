/** The home page: one conversation drawn by three apps, the pieces that play, the looks. */
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

/** The moment the three apps have reached together. */
const step = (page: Page) => page.locator('.world--shadcn .shot.is-on').getAttribute('data-step');
const live = (page: Page) => page.frameLocator('.world__screen iframe');

test('the app is on the first screen, and one app lives', async ({ page }) => {
    await page.goto('/');
    const box = await page.locator('.world--aparte .world__window').boundingBox();
    expect(box!.y).toBeLessThan(520);
    await expect(page.locator('iframe')).toHaveCount(1);
    await expect(live(page).locator('aparte-composer')).toBeVisible();
});

test('it plays up to the approval, and leaves the reader where they are', async ({ page }) => {
    await page.goto('/');
    // Reading further down: a panel that opens in a frame, or in a piece, must not bring them back up.
    // An edge of the frame stays on the screen: WebKit holds one that nobody sees.
    await page.evaluate(() => scrollTo(0, scrollY + document.querySelector('.trio')!.getBoundingClientRect().bottom - 140));
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => scrollY);
    await expect.poll(() => step(page), { timeout: 30_000 }).toBe('approval');
    await expect(live(page).getByRole('button', { name: 'Book it' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
});

test('the yes is the reader’s: the booking answers it', async ({ page }) => {
    await page.goto('/');
    await expect.poll(() => step(page), { timeout: 30_000 }).toBe('approval');
    await live(page).getByRole('button', { name: 'Book it' }).click();
    await expect(live(page).getByText('Booking confirmed')).toBeVisible();
    await expect.poll(() => step(page)).toBe('done');
});

for (const [kit, name] of [['shadcn', 'shadcn/ui'], ['material', 'Angular Material']] as const) {
    test(`the ${name} app lives on a press, at the same moment`, async ({ page }) => {
        await page.goto('/');
        await expect.poll(() => step(page), { timeout: 30_000 }).toBe('approval');
        await page.locator(`.world--${kit} .world__live`).click();
        await expect(page.locator(`.world--${kit} iframe`)).toHaveCount(1);
        await expect(page.locator('.world__screen iframe')).toHaveCount(1);
        await expect(live(page).getByRole('button', { name: 'Book it' })).toBeVisible({ timeout: 20_000 });
    });
}

test('it holds still for who asked', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    expect(await step(page)).toBe('approval');
    await page.locator('.bits').scrollIntoViewIfNeeded();
    await expect(page.locator('[data-moment="composer"] aparte-composer').first()).toBeVisible();
    const drawn = () => page.locator('[data-moment="composer"], [data-moment="approval"], [data-moment="agents"]').evaluateAll((all) => all.map((one) => one.textContent).join('|'));
    await page.waitForTimeout(500);
    const first = await drawn();
    await page.waitForTimeout(3000);
    expect(await drawn()).toBe(first);
});

test('a look is worn on a press, and the page says how', async ({ page }) => {
    await page.goto('/');
    await page.locator('.wear').scrollIntoViewIfNeeded();
    const app = page.locator('.wear .moment__app');
    await expect(app).toBeVisible();
    for (const [name, id] of [['Neon', 'neon'], ['Retro 95', 'retro-95']] as const) {
        await page.getByRole('button', { name, exact: true }).click();
        await expect(app).toHaveAttribute('data-aparte-skin', id);
        await expect(page.locator('.wear__code')).toHaveText(`<html data-aparte-skin="${id}">`);
    }
    await page.getByRole('button', { name: 'Stage', exact: true }).click();
    await expect(app).not.toHaveAttribute('data-aparte-skin');
});

for (const width of [320, 390, 768, 1024]) {
    test(`nothing passes the edge at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((done) => { setTimeout(done, 60); }); } });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
}

for (const theme of ['light', 'dark'] as const) {
    test(`everything on it can be read, in ${theme}`, async ({ page }) => {
        await page.addInitScript((value) => localStorage.setItem('starlight-theme', value), theme);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto('/');
        await page.locator('.wear').scrollIntoViewIfNeeded();
        await expect(page.locator('.wear .aparte-approval-option').first()).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((one) => `${one.id}: ${one.nodes.map((node) => node.target.flat().join(' ')).join(', ')}`)).toEqual([]);
    });
}

for (const width of [768, 1024, 1280, 1536]) {
    test(`every piece reads at ${width}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width, height: 720 });
        await page.goto('/');
        await page.locator('.bits').scrollIntoViewIfNeeded();
        await expect(page.locator('[data-moment="agents"] aparte-chat-bubble').first()).toBeVisible();
        const tiles = await page.locator('.bit').evaluateAll((all) => all.map((tile) => {
            const edge = tile.getBoundingClientRect();
            const inside = [...tile.querySelectorAll('.bit__piece, .bit__piece .aparte-rich-card, .bit__code')].every((one) => one.getBoundingClientRect().right <= edge.right + 1 && one.scrollWidth <= one.clientWidth + 1);
            return { words: tile.querySelector('.bit__say p')!.getBoundingClientRect().width >= 200, inside };
        }));
        expect(tiles).toEqual(Array(6).fill({ words: true, inside: true }));
    });
}

test('nothing under a piece moves while it plays', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/');
    for (const name of ['composer', 'sources', 'diff']) {
        await page.locator(`[data-moment="${name}"]`).scrollIntoViewIfNeeded();
        await expect(page.locator(`[data-moment="${name}"] .moment__room`)).toBeAttached();
    }
    await page.waitForTimeout(800);
    // The diff has the tallest play: a note is opened, written and sent.
    const heights = await page.evaluate(async () => {
        const seen = new Set<number>(), end = performance.now() + 7000;
        while (performance.now() < end) {
            seen.add(document.querySelector<HTMLElement>('.bits')!.offsetHeight);
            await new Promise((done) => { requestAnimationFrame(done); });
        }
        return [...seen];
    });
    expect(heights).toHaveLength(1);
});

test('the header names the version the pages are written for', async ({ page }) => {
    await page.goto('/');
    const chip = page.locator('.site-version');
    await expect(chip).toHaveText(/^v\d+\.\d+/);
    const href = await chip.getAttribute('href');
    const answer = await page.request.get(href!.split('#')[0]!);
    expect(answer.ok(), href!).toBe(true);
});

test('every library that has a kit is one press away', async ({ page }) => {
    await page.goto('/');
    const also = page.locator('.home-also a');
    expect(await also.allInnerTexts()).toEqual(expect.arrayContaining(['Tailwind', 'Bootstrap', 'daisyUI', 'MUI', 'Ant Design', 'Mantine', 'Vuetify']));
    await also.filter({ hasText: 'Tailwind' }).click();
    await expect(page.getByRole('radio', { name: 'Tailwind' })).toBeChecked();
});
