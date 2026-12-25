/**
 * The Docs, as somebody arriving finds them: a short menu, a page of six doors, guides that open on what most readers
 * came for, and the rest of each one press away, at the addresses it always had.
 */
import { expect, test } from '@playwright/test';

test('the menu is short, and the rest is folded under one name', async ({ page }) => {
    await page.goto('/guides/');
    const links = page.locator('#site-nav .site-tree__link');
    expect(await links.filter({ visible: true }).count()).toBeLessThanOrEqual(23);
    const further = page.locator('#site-nav .site-tree__group', { has: page.getByText('Go further', { exact: true }) }).first();
    await expect(further).not.toHaveAttribute('open');
    await page.goto('/guides/engine/');
    await expect(page.locator('#site-nav .site-tree__link[aria-current="page"]'), 'it opens on the page being read').toBeInViewport();
});

test('the first page opens six doors, each with its picture', async ({ page, request }) => {
    await page.goto('/guides/');
    const doors = page.locator('.doors__door');
    await expect(doors).toHaveCount(6);
    for (const door of await doors.all()) {
        const href = (await door.getAttribute('href'))!;
        expect((await request.get(href)).status(), href).toBe(200);
        await door.scrollIntoViewIfNeeded();
        await expect.poll(() => door.locator('img').evaluateAll((all) => all.filter((img) => getComputedStyle(img).display !== 'none').map((img) => (img as HTMLImageElement).naturalWidth > 0)), href).toEqual([true]);
    }
});

test('a guide folds what few readers need, and a link to it opens it', async ({ page }) => {
    await page.goto('/guides/tools/');
    const further = page.locator('[data-further]');
    await expect(further).not.toHaveAttribute('open');
    await expect(page.locator('.site-toc').getByRole('link', { name: 'Decide in code' })).toBeHidden();
    await page.locator('main').getByRole('link', { name: 'setApprovalPolicy' }).first().click();
    await expect(further).toHaveAttribute('open', '');
    await expect(page.getByRole('heading', { name: 'Decide in code' })).toBeInViewport();
    await expect(page.locator('.site-toc').getByRole('link', { name: 'Decide in code' })).toBeVisible();
    await page.goto('/guides/');
    await page.goto('/guides/tools/#custom-tool-renderer');
    await expect(page.getByRole('heading', { name: 'Custom tool renderer' }), 'from another page').toBeInViewport();
});

test('the framework is said once, and every example follows it', async ({ page }) => {
    await page.goto('/guides/getting-started/');
    const select = page.getByLabel('Examples in');
    await expect(select).toHaveValue('Vanilla');
    await select.selectOption('Vue');
    const chosen = page.locator('[data-sync-key="framework"] [role="tab"][aria-selected="true"]');
    for (const name of await chosen.allTextContents()) expect(name.trim()).toBe('Vue');
    await page.goto('/guides/attachments/');
    await expect(select).toHaveValue('Vue');
    await expect(chosen.first()).toHaveText('Vue');
    await page.locator('main').getByRole('tab', { name: 'Angular' }).first().click();
    await expect(select, 'and it follows a tab').toHaveValue('Angular');
});

test('React Native is a choice too: no example is written in it, so it opens its page', async ({ page }) => {
    await page.goto('/guides/getting-started/');
    const select = page.getByLabel('Examples in');
    const shown = () => select.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]!.text);
    await select.selectOption('Svelte');
    await select.selectOption({ label: 'React Native' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add an AI chat to an Expo app');
    expect(await shown(), 'its page says where one is').toBe('React Native');
    await page.goBack();
    await expect(page).toHaveURL(/getting-started/);
    expect(await shown(), 'and who comes back finds the examples as they were').toBe('Svelte');
    await expect(page.locator('[data-sync-key="framework"] [role="tab"][aria-selected="true"]').first()).toHaveText('Svelte');
});

for (const width of [375, 1024, 1280, 1600]) {
    test(`nothing leaves the page at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const path of ['/guides/', '/guides/tools/#decide-in-code', '/guides/getting-started/']) {
            await page.goto(path);
            expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
        }
    });
}

test('the page of an upgrade says first what everybody does, and keeps each address', async ({ page }) => {
    await page.goto('/guides/upgrading/');
    await expect(page.getByRole('heading', { name: 'Does this concern you?' })).toBeVisible();
    await expect(page.locator('[data-further]')).toContainText('Every change, in detail');
    await page.goto('/guides/');
    await page.goto('/guides/upgrading/#svelte-5-and-one-set-of-components');
    await expect(page.getByRole('heading', { name: 'Svelte 5, and one set of components' })).toBeInViewport();
});
