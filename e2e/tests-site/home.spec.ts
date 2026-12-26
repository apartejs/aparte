/** The home page: one conversation drawn by an app for each library, the pieces that play, the looks. */
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

/** The moment the apps on the screen have reached together. */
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

const ALL = ['Bootstrap', 'daisyUI', 'Tailwind', 'shadcn/ui', 'aparté', 'Angular Material', 'MUI', 'Ant Design', 'Mantine', 'Vuetify'];
test('every library is on the first screen by its name, and a press puts it in the middle, alive', async ({ page }) => {
    await page.goto('/');
    const names = page.getByRole('navigation', { name: 'Drawn with' }).getByRole('button');
    expect(await names.allInnerTexts()).toEqual(ALL);
    const shown = async () => {
        const boxes = await page.locator('.world:visible').evaluateAll((all) => all.map((one) => [one.getBoundingClientRect().x, one.querySelector('b')!.textContent!] as const));
        return boxes.sort(([a], [b]) => a - b).map(([, name]) => name);
    };
    expect(await shown()).toEqual(['shadcn/ui', 'aparté', 'Angular Material']);
    await expect.poll(() => step(page), { timeout: 30_000 }).toBe('approval');
    // The ends of the row too: it goes round.
    for (const [name, three] of [['MUI', ['Angular Material', 'MUI', 'Ant Design']], ['Vuetify', ['Mantine', 'Vuetify', 'Bootstrap']], ['Bootstrap', ['Vuetify', 'Bootstrap', 'daisyUI']]] as const) {
        await names.filter({ hasText: name }).click();
        await expect.poll(shown).toEqual(three);
        await expect(page.locator('.world__screen iframe')).toHaveCount(1);
        await expect(page.locator('.world.held b')).toHaveText(name);
        await expect(names.filter({ hasText: name })).toHaveAttribute('aria-current', 'true');
        await expect(live(page).getByRole('button', { name: 'Book it' })).toBeVisible({ timeout: 20_000 });
        await expect.poll(() => page.locator('.world:visible:not(.held) .shot.is-on img:visible').evaluateAll((all) => (all as HTMLImageElement[]).map((img) => img.naturalWidth > 0))).toEqual([true, true]);
    }
});

test('on a phone the row of names slides with the apps', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const names = page.getByRole('navigation', { name: 'Drawn with' }).getByRole('button');
    await names.filter({ hasText: 'Vuetify' }).click();
    await expect(page.locator('.world--vuetify')).toBeInViewport({ ratio: 0.6 });
    await expect(names.filter({ hasText: 'Vuetify' })).toBeInViewport({ ratio: 1 });
    await expect(names.filter({ hasText: 'Vuetify' })).toHaveAttribute('aria-current', 'true');
});

for (const [what, viewport] of [['a screen', { width: 1440, height: 900 }], ['a phone', { width: 390, height: 844 }]] as const) {
    test(`the page keeps its height while its pieces are drawn, on ${what}`, async ({ page }) => {
        // They come when the reader is near. The page grew by a thousand pixels then, and a press on a library fell on a look.
        await page.setViewportSize(viewport);
        await page.route(/moments\.[^/]*\.js$/, async (route) => { await new Promise((r) => { setTimeout(r, 700); }); await route.continue(); });
        await page.goto('/');
        const height = () => page.locator('.home').evaluate((home) => home.getBoundingClientRect().height);
        await page.locator('.sheet').scrollIntoViewIfNeeded();
        await expect(page.locator('.moment'), 'none is drawn yet').toHaveCount(0);
        const before = await height();
        await expect(page.locator('.moment')).toHaveCount(await page.locator('[data-moment], [data-live]').count(), { timeout: 20_000 });
        await expect(page.locator('.wear .aparte-elicitation, .wear aparte-elicitation').first()).toBeAttached();
        await page.waitForTimeout(300);
        expect(Math.abs(await height() - before)).toBeLessThan(140);
    });
}

test('the controls are those of the library chosen, and lead to it', async ({ page }) => {
    await page.goto('/');
    const sheet = page.locator('.sheet'), names = sheet.getByRole('button'), pictures = sheet.locator('.chip:visible img:visible');
    expect(await names.allInnerTexts()).toEqual(ALL);
    await sheet.scrollIntoViewIfNeeded();
    for (const name of ALL) {
        await names.filter({ hasText: name }).click();
        await expect(pictures).toHaveCount(4);
        for (const picture of await pictures.all()) await expect(picture).toHaveAttribute('alt', new RegExp(`drawn with ${name}$`));
        await expect.poll(() => pictures.evaluateAll((all) => (all as HTMLImageElement[]).every((img) => img.naturalWidth > 0)), name).toBe(true);
    }
    await page.getByRole('link', { name: 'Compose a chat with Vuetify' }).click();
    await expect(page.getByRole('radio', { name: 'Vuetify' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Vue', exact: true })).toBeChecked();
});
