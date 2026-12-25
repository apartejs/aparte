/** What every page of the site shares: its theme, its titles, its links. */
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

const PAGES = ['/', '/guides/tools/', '/components/composer/', '/roadmap/', '/models/', '/templates/', '/products/', '/changelog/'];
const theme = (page: Page) => page.evaluate(() => [document.documentElement.dataset['theme'], document.documentElement.dataset['aparteTheme']]);

test.describe('on a machine in dark', () => {
    test.use({ colorScheme: 'dark' });
    test('the site opens in light, and Dark holds', async ({ page }) => {
        for (const path of [...PAGES, '/templates/assistant/']) {
            await page.goto(path);
            expect(await theme(page), path).toEqual(['light', 'light']);
        }
        await page.goto('/guides/tools/');
        await page.getByRole('button', { name: 'Theme' }).click();
        await page.getByRole('menuitemradio', { name: 'Dark' }).click();
        await page.goto('/');
        expect(await theme(page)).toEqual(['dark', 'dark']);
    });
    test('System follows the machine', async ({ page }) => {
        await page.goto('/guides/tools/');
        await page.getByRole('button', { name: 'Theme' }).click();
        await page.getByRole('menuitemradio', { name: 'System' }).click();
        expect(await theme(page)).toEqual(['dark', 'dark']);
        await page.emulateMedia({ colorScheme: 'light' });
        await expect.poll(() => theme(page)).toEqual(['light', 'light']);
        await page.reload();
        await page.getByRole('button', { name: 'Theme' }).click();
        await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeChecked();
    });
});

for (const width of [390, 780, 860, 1024, 1180]) {
    test(`a guide keeps within the window at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/guides/tools/');
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    });
}

test('one face for every title', async ({ page }) => {
    for (const path of PAGES) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        const title = page.locator('main h1').first();
        expect(await title.evaluate((h1) => getComputedStyle(h1).fontFamily.split(',')[0]!.replaceAll('"', '')), path).toBe('Bodoni Moda');
        expect(await page.evaluate(() => [...document.fonts].some((font) => font.family.replaceAll('"', '') === 'Bodoni Moda' && font.status === 'loaded')), path).toBe(true);
    }
});

test('the page being read is the one marked in the list', async ({ page }) => {
    await page.goto('/guides/tools/');
    const current = page.locator('.site-tree__link[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toBeInViewport();
});

test('the page of the skins puts them on a chat', async ({ page }) => {
    await page.goto('/guides/skins/');
    const chat = page.frameLocator('[data-skin-picker] iframe').locator('html');
    await page.locator('[data-skin-picker]').scrollIntoViewIfNeeded();
    await expect(page.frameLocator('[data-skin-picker] iframe').getByText('Book the Pier Café?')).toBeVisible();
    const ground = () => chat.evaluate((root) => getComputedStyle(root.querySelector('aparte-chat')!).getPropertyValue('--aparte-bg').trim());
    const own = await ground();
    await page.getByRole('button', { name: 'Neon' }).click();
    await expect(chat).toHaveAttribute('data-aparte-skin', 'neon');
    await expect(chat, 'a skin of one light brings it').toHaveAttribute('data-aparte-theme', 'dark');
    const night = await ground();
    expect(night, 'its stylesheet is there').not.toBe(own);
    await page.getByRole('button', { name: 'Nord' }).click();
    await expect(chat).toHaveAttribute('data-aparte-palette', 'nord');
    await expect(chat, 'and a palette the other light').toHaveAttribute('data-aparte-theme', 'light');
    expect(await ground(), 'its stylesheet too').not.toBe(night);
    await expect(page.locator('[data-skin-code]')).toHaveText('<html data-aparte-skin="neon" data-aparte-palette="nord">');
    await page.getByRole('button', { name: 'Its own' }).click();
    await expect(chat).not.toHaveAttribute('data-aparte-palette', /./);
    await page.getByRole('button', { name: 'Stage' }).click();
    await expect(chat).not.toHaveAttribute('data-aparte-skin', /./);
    expect(await ground()).toBe(own);
});
