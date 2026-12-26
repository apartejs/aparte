/** `/compose/`: what is set is on the chat, whoever's components draw it, and the code says the same thing. */
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({ page }) => page.route(/analytics\./, (route) => route.abort()));

const chat = (page: Page) => page.frameLocator('#compose-chat iframe');
const pick = (page: Page, name: string, value: string) => page.locator(`label:not([hidden]) > input[name="${name}"][value="${value}"]`).check({ force: true });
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
    await pick(page, 'framework', 'Svelte');
    expect(await code(page)).toContain('createAparteClient');
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Svelte', exact: true })).toBeChecked();
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-skin', 'neon');
    await expect(page.getByRole('switch', { name: 'Avatars' })).toBeChecked();
});

test('an agent, in one press: its log, its commands beside, and the code of it', async ({ page }) => {
    await page.goto('/compose/');
    await page.getByRole('button', { name: /^Agent/ }).click();
    await expect(chat(page).locator('aparte-chat')).toHaveAttribute('message-layout', 'log');
    await expect(chat(page).locator('aparte-terminal')).toContainText('pnpm test');
    await expect(page.getByRole('button', { name: /^Agent/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Question', exact: true }).click();
    await expect(chat(page).getByRole('button', { name: /^Allow/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Code' }).click();
    for (const line of ["setupTerminal({ tool: 'run_command' })", 'message-layout="log"', '<aparte-terminal for="chat">']) expect(await code(page)).toContain(line);
    // A look goes on it, and the other start takes its place.
    await pick(page, 'skin', 'terminal');
    await expect(page.getByRole('button', { name: /^Agent/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('tab', { name: 'Chat' }).click();
    await page.getByRole('button', { name: /^Chat Its steps/ }).click();
    await expect(chat(page).locator('aparte-terminal')).toHaveCount(0);
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-skin', 'terminal');
});

for (const start of ['', '?composer=stacked&terminal=true&messages=log', '?kit=bootstrap']) {
    test(`the welcome stands over the message box, as the code has it ${start}`, async ({ page }) => {
        await page.goto(`/compose/${start}`);
        await page.getByRole('button', { name: 'Empty', exact: true }).click();
        const title = chat(page).getByRole('heading', { name: 'What can I help with?' });
        await expect(title).toBeVisible({ timeout: 20_000 });
        await expect.poll(async () => {
            const [words, box] = [await title.boundingBox(), await chat(page).locator('aparte-composer').boundingBox()];
            return words!.y + words!.height <= box!.y;
        }).toBe(true);
    });
}

test('the code gives the chat a height in every framework, or its split when it has one', async ({ page }) => {
    await page.goto('/compose/');
    await page.getByRole('tab', { name: 'Code' }).click();
    for (const [framework, chatTag, splitTag, height] of [
        ['Vanilla', '<aparte-chat', '<aparte-split', 'style="height: 32rem"'], ['React', '<AparteChat', '<AparteSplit', "style={{ height: '32rem' }}"],
        ['Vue', '<AparteChat', '<aparte-split', 'style="height: 32rem"'], ['Svelte', '<AparteChat', '<aparte-split', 'style="height: 32rem"'], ['Angular', '<aparte-chat', '<aparte-split', 'style="height: 32rem"'],
    ] as const) {
        await pick(page, 'framework', framework);
        await page.getByRole('switch', { name: 'The commands an agent runs' }).uncheck();
        const line = async (tag: string) => (await code(page)).split('\n').find((one) => one.trim().startsWith(tag) || one.includes(`return ${tag}`));
        expect(await line(chatTag), framework).toContain(height);
        await page.getByRole('switch', { name: 'The commands an agent runs' }).check();
        expect(await line(splitTag), framework).toContain(height);
        expect(await line(chatTag), `${framework}: the chat fills its pane`).not.toContain(height);
    }
});

test('in a dark page the chat starts dark, and an address that says light is light', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('starlight-theme', 'dark'));
    await page.goto('/compose/');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'dark');
    await expect(page.locator('input[name="theme"][value="dark"]')).toBeChecked();
    await pick(page, 'theme', 'light');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'light');
    await page.reload();
    await expect(page.locator('input[name="theme"][value="light"]')).toBeChecked();
    await page.getByRole('button', { name: 'Start again' }).click();
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'dark');
});

test('leaving a dark skin gives the light back', async ({ page }) => {
    await page.goto('/compose/');
    await pick(page, 'skin', 'cyberpunk');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'dark');
    await pick(page, 'skin', '');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-theme', 'light');
});

const ANY = ['Vanilla', 'React', 'Vue', 'Svelte', 'Angular'];
for (const [kit, frameworks, part] of [
    ['shadcn', ['React', 'Vue', 'Svelte'], 'aparteKit'], ['material', ['Angular'], 'materialKit'],
    ['tailwind', ANY, 'tailwindKit'], ['bootstrap', ANY, 'bootstrapKit'], ['daisyui', ANY, 'daisyKit'], // classes
    ['mui', ['React'], 'muiKit'], ['antd', ['React'], 'antdKit'], ['mantine', ['React'], 'mantineKit'], ['vuetify', ['Vue'], 'vuetifyKit'],
] as const) {
    test(`${kit}: the same settings, its own components`, async ({ page }) => {
        await page.goto('/compose/?composer=stacked');
        for (const name of ANY) {
            await pick(page, 'framework', name);
            await expect(page.locator(`label:not([hidden]) > input[name="kit"][value="${kit}"]`), name).toHaveCount((frameworks as readonly string[]).includes(name) ? 1 : 0);
        }
        await pick(page, 'framework', frameworks[0]);
        await pick(page, 'kit', kit);
        await page.getByRole('button', { name: 'Question', exact: true }).click();
        await expect(chat(page).getByRole('button', { name: 'Book it' })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByText('Skin', { exact: true })).toBeHidden();
        await page.getByRole('tab', { name: 'Code' }).click();
        for (const framework of frameworks) {
            await pick(page, 'framework', framework);
            await expect(async () => { expect(await code(page)).toContain(`setKit(${part})`); }).toPass();
        }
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

test('every surface has its colour, by day and by night, and the code says it', async ({ page }) => {
    await page.goto('/compose/');
    const seen = (name: string) => chat(page).locator('aparte-chat').evaluate((el, of) => { const probe = el.appendChild(document.createElement('i')); probe.style.color = `var(${of})`; const { color } = getComputedStyle(probe); probe.remove(); return color; }, name);
    await expect(page.locator('[data-colour="ground"] input'), 'a row shows what the look has').not.toHaveValue('#ffffff');
    await page.locator('[data-colour="ground"] input').fill('#fff1e0');
    await page.locator('[data-colour="box"] input').fill('#ffe0c0');
    await expect.poll(() => seen('--aparte-bg')).toBe('rgb(255, 241, 224)');
    await expect.poll(() => seen('--aparte-input-bg')).toBe('rgb(255, 224, 192)');
    await pick(page, 'theme', 'dark');
    await expect(page.getByText('the colours of the dark side')).toBeVisible();
    expect(await seen('--aparte-bg'), 'the day stays out of the night').not.toBe('rgb(255, 241, 224)');
    await page.locator('[data-colour="ground"] input').fill('#101820');
    await page.getByRole('tab', { name: 'Code' }).click();
    for (const line of ['[data-aparte-theme="light"]', '--aparte-bg: #fff1e0;', '[data-aparte-theme="dark"]', '--aparte-bg: #101820;']) expect(await code(page)).toContain(line);
    await page.getByRole('button', { name: 'Background: back to the look’s own' }).click();
    await expect.poll(() => code(page)).not.toContain('#101820');
});

test('a palette made from the accent, a warning for a text nobody reads, and all of it on any skin', async ({ page }) => {
    await page.goto('/compose/');
    await page.getByRole('button', { name: 'Blue' }).click();
    await page.getByRole('button', { name: 'Match the rest to the accent' }).click();
    await expect(page).toHaveURL(/light=ground-.*accent-1d4ed8.*dark=ground-/);
    await expect(page.locator('[data-hard]')).toBeHidden();
    await page.locator('[data-colour="text"] input').fill('#c8d0e8');
    await expect(page.locator('[data-hard]')).toContainText('The text is hard to read on the background');
    await page.getByRole('button', { name: 'Take them all back' }).click();
    await expect(page.locator('[data-hard]')).toBeHidden();
    await pick(page, 'skin', 'retro-95');
    await page.locator('[data-colour="raised"] input').fill('#c8e6c9');
    await expect.poll(() => chat(page).locator('aparte-chat').evaluate((el) => getComputedStyle(el).getPropertyValue('--aparte-surface-1').trim())).toBe('#c8e6c9');
});

test('a palette goes on a skin, gives it its other light, and is one word in the code', async ({ page }) => {
    await page.goto('/compose/?skin=neon');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-skin', 'neon');
    await expect(page.locator('input[name="theme"][value="light"]')).toBeDisabled();
    const ground = () => chat(page).locator('aparte-chat').evaluate((el) => getComputedStyle(el).getPropertyValue('--aparte-bg').trim());
    const own = await ground();
    await pick(page, 'palette', 'nord');
    await expect(chat(page).locator('html')).toHaveAttribute('data-aparte-palette', 'nord');
    await expect.poll(ground).not.toBe(own);
    await expect(page.locator('input[name="theme"][value="light"]')).toBeEnabled();
    await pick(page, 'theme', 'light');
    await expect.poll(ground).toBe('#e5e9f0');
    await page.getByRole('tab', { name: 'Code' }).click();
    for (const line of ['@aparte/kit/skins/neon.css', '@aparte/kit/palettes/nord.css', 'data-aparte-palette="nord"']) expect(await code(page)).toContain(line);
    await pick(page, 'palette', '');
    await expect(chat(page).locator('html'), 'and the skin is back in its own light').toHaveAttribute('data-aparte-theme', 'dark');
});

test('the framework comes first: its libraries under their own names, and it is the one of the docs', async ({ page }) => {
    await page.goto('/compose/');
    const names = () => page.locator('label:not([hidden]):has(> input[name="kit"])').allInnerTexts();
    await expect(page.getByRole('radio', { name: 'Vanilla' })).toBeChecked();
    expect(await names()).toEqual(['aparté', 'Tailwind', 'Bootstrap', 'daisyUI']);
    await pick(page, 'framework', 'React');
    expect(await names()).toEqual(['aparté', 'shadcn/ui', 'MUI', 'Ant Design', 'Mantine', 'Tailwind', 'Bootstrap', 'daisyUI']);
    await pick(page, 'kit', 'shadcn');
    await pick(page, 'framework', 'Vue');
    expect(await names()).toEqual(['aparté', 'shadcn-vue', 'Vuetify', 'Tailwind', 'Bootstrap', 'daisyUI']);
    await expect(page.getByRole('radio', { name: 'shadcn-vue' }), 'the same library, under its name there').toBeChecked();
    await expect(page).toHaveURL(/kit=shadcn&framework=Vue/);
    await page.reload();
    await expect(page.getByRole('radio', { name: 'shadcn-vue' })).toBeChecked();
    await pick(page, 'framework', 'Angular');
    await expect(page.getByRole('radio', { name: 'aparté' }), 'one that is not made for it gives ours back').toBeChecked();
    await page.goto('/guides/getting-started/');
    await expect(page.getByLabel('Examples in')).toHaveValue('Angular');
    await page.goto('/compose/');
    await expect(page.getByRole('radio', { name: 'Angular', exact: true })).toBeChecked();
    await page.goto('/compose/?kit=mui');
    await expect(page.getByRole('radio', { name: 'React', exact: true }), 'an address with a library is in its framework').toBeChecked();
    await page.getByRole('link', { name: /^React Native/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Add an AI chat to an Expo app');
});

test('the guide shows the chat in each library, in the light of the page, and a picture opens it live', async ({ page }) => {
    const fetched: string[] = [];
    page.on('request', (request) => { const name = /\/kits\/([\w-]+)\.webp$/.exec(request.url())?.[1]; if (name) fetched.push(name); });
    await page.goto('/guides/kits/');
    const pictures = page.locator('.kits-board a');
    await expect(pictures).toHaveCount(9);
    for (const picture of await pictures.all()) {
        const image = picture.locator('img:visible');
        await image.scrollIntoViewIfNeeded();
        await expect(image).toHaveAttribute('alt', /drawn with .+: .+/);
        await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    expect(fetched.filter((name) => name.endsWith('-dark')), 'the pictures of the other light stay where they are').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole('link', { name: /drawn with Mantine/ }).click();
    await expect(page.locator('input[name="kit"][value="mantine"]')).toBeChecked();
});
