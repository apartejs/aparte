/** `/compose/`: what is set is on the chat, whoever's components draw it, and the code says the same thing. */
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

const chat = (page: Page) => page.frameLocator('#compose-chat iframe');
const pick = (page: Page, name: string, value: string) => page.locator(`input[name="${name}"][value="${value}"]`).check({ force: true });
const code = (page: Page) => page.locator('#compose-code').innerText();

test('the chat is whole on a small computer, and stays while the settings scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 680 });
    await page.goto('/compose/');
    const field = chat(page).locator('aparte-composer');
    await expect(field).toBeVisible();
    const bottom = () => page.locator('#compose-chat').evaluate((box) => box.getBoundingClientRect().bottom - innerHeight);
    expect(await bottom(), 'its end is on the screen').toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Start again' }).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
    await expect(field).toBeInViewport();
});

test('a setting is on the chat and in the code, and the address brings it back', async ({ page }) => {
    await page.goto('/compose/');
    await expect(chat(page).getByText('Assistant', { exact: true })).toBeVisible();
    await pick(page, 'skin', 'neon');
    await page.getByRole('switch', { name: /Assistant/ }).uncheck();
    await page.getByRole('switch', { name: 'Avatars' }).check();
    await page.getByRole('switch', { name: 'Copy' }).check();
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-skin', 'neon');
    await expect(chat(page).getByText('Assistant', { exact: true })).toBeHidden();
    await expect(chat(page).locator('.aparte-avatar').first()).toBeVisible();
    await page.getByRole('tab', { name: 'Code' }).click();
    for (const line of ['@aparte/kit/skins/neon.css', 'data-aparte-skin="neon" data-aparte-theme="dark"', 'setBubbleActions({ copy: true })', 'setAvatarProvider', '--aparte-message-assistant-header: none']) expect(await code(page)).toContain(line);
    await page.getByRole('button', { name: 'Svelte' }).click();
    expect(await code(page)).toContain('createAparteClient');
    await page.reload();
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-skin', 'neon');
    await expect(page.getByRole('switch', { name: 'Avatars' })).toBeChecked();
});

test('leaving a dark skin gives the light back', async ({ page }) => {
    await page.goto('/compose/');
    await pick(page, 'skin', 'cyberpunk');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'dark');
    await pick(page, 'skin', '');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'light');
});

for (const [kit, framework, part] of [
    ['shadcn', 'React', 'aparteKit'], ['material', 'Angular', 'materialKit'], ['mui', 'React', 'muiKit'], ['vuetify', 'Vue', 'vuetifyKit'], ['antd', 'React', 'antdKit'], ['mantine', 'React', 'mantineKit'],
    ['bootstrap', '', 'bootstrapKit'], ['daisyui', '', 'daisyKit'], // classes: any framework
] as const) {
    test(`${kit}: the same settings, its own components`, async ({ page }) => {
        await page.goto('/compose/?composer=stacked');
        await pick(page, 'kit', kit);
        await page.getByRole('button', { name: 'Question', exact: true }).click();
        await expect(chat(page).getByRole('button', { name: 'Book it' })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByText('Skin', { exact: true })).toBeHidden();
        await page.getByRole('tab', { name: 'Code' }).click();
        for (const name of ['React', 'Vue', 'Svelte', 'Angular', 'HTML']) {
            await expect(page.getByRole('button', { name, exact: true }), name).toBeVisible({ visible: framework === '' || name === framework });
        }
        expect(await code(page)).toContain(`setKit(${part})`);
    });
}

for (const scheme of ['light', 'dark'] as const) {
    test(`it reads and works without a mouse, ${scheme}`, async ({ page }) => {
        await page.addInitScript((theme) => localStorage.setItem('starlight-theme', theme), scheme);
        await page.goto('/compose/');
        await expect(chat(page).locator('aparte-composer')).toBeVisible();
        for (const tab of ['Chat', 'Code']) {
            await page.getByRole('tab', { name: tab }).click();
            const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
            expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), tab).toEqual([]);
        }
    });
}
