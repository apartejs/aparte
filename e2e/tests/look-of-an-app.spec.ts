/**
 * An app that has a look of its own keeps it: what it writes on our parts, with one class or one
 * variable, is what is drawn, under the kit's own signature too.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

// Read when a test runs: the list of the tests is asked for where nothing is built.
let whole = '';
test.beforeAll(() => { whole = readFileSync(fileURLToPath(new URL('../../packages/plugins/kit/dist/index.css', import.meta.url)), 'utf8'); });
let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ viewport: { width: 1200, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const draw = async (page: Page, html: string, css = ''): Promise<void> => {
    await drawScene(page, js, whole + css, 'one');
    await page.evaluate((given) => { document.body.style.margin = '0'; document.body.innerHTML = given; }, html);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const ground = (page: Page, selector: string) => page.evaluate((given) => getComputedStyle(document.querySelector(given)!).backgroundColor, selector);
const SHELL = (more = '') => `<div style="height:700px"><div class="aparte-app-shell"><aparte-sidebar><div class="aparte-sidebar__header">Mark</div></aparte-sidebar>
    <header class="aparte-app-header">Title</header><div class="aparte-app-shell__main"><aparte-chat ${more}></aparte-chat></div></div></div>`;

test('in the shell, the ground an app gives its header or its chat is drawn', async ({ page }) => {
    await draw(page, SHELL('class="mine"'), '.aparte-app-header { background: rgb(11, 37, 69); } .mine { background: rgb(1, 2, 3); }');
    expect(await ground(page, '.aparte-app-header')).toBe('rgb(11, 37, 69)');
    expect(await ground(page, '.mine')).toBe('rgb(1, 2, 3)');
});

test('in the shell, a chat with a theme of its own has its own ground, and the others let the lamp through', async ({ page }) => {
    await draw(page, SHELL('data-aparte-theme="dark"'));
    expect(await ground(page, 'aparte-chat')).toBe('rgb(21, 17, 28)');
    await draw(page, SHELL());
    expect(await ground(page, 'aparte-chat')).toBe('rgba(0, 0, 0, 0)');
    expect(await ground(page, '.aparte-app-header')).toBe('rgba(0, 0, 0, 0)');
});

test('a sidebar has the ground the app gives it, as a drawer too, and one of ours outside the shell', async ({ page }) => {
    const navy = ':root { --aparte-sidebar-bg: rgb(11, 37, 69); }';
    await draw(page, SHELL(), navy);
    expect(await ground(page, 'aparte-sidebar')).toBe('rgb(11, 37, 69)');
    await page.evaluate(() => document.querySelector('aparte-sidebar')!.setAttribute('data-drawer', ''));
    expect(await ground(page, 'aparte-sidebar')).toBe('rgb(11, 37, 69)');
    await draw(page, SHELL());
    expect(await ground(page, 'aparte-sidebar')).toBe('rgba(0, 0, 0, 0)');
    await page.evaluate(() => document.querySelector('aparte-sidebar')!.setAttribute('data-drawer', ''));
    expect(await ground(page, 'aparte-sidebar')).toBe('rgb(243, 241, 248)');
    await draw(page, '<div style="display:flex;height:500px"><aparte-sidebar>Alone</aparte-sidebar><main>A page</main></div>');
    expect(await ground(page, 'aparte-sidebar')).toBe('rgb(232, 228, 240)');
});

test('the inset of the text moves with its variable, on the line of the buttons too, and with a rule', async ({ page }) => {
    const inset = async (css: string): Promise<number> => {
        await draw(page, '<div style="height:400px"><aparte-chat composer-layout="inline"></aparte-chat></div>', css);
        return page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.aparte-ci-editor')!).paddingLeft));
    };
    const ours = await inset('');
    expect(ours).toBeCloseTo(8, 0);
    expect(await inset('aparte-chat { --aparte-input-padding-x: 25px; }')).toBeCloseTo(ours + 10, 0);
    expect(await inset('aparte-composer-input .aparte-ci-editor { padding: 3px; }')).toBe(3);
});

test('a ticked box is read on a pale brand, and in the ink the app names for it', async ({ page }) => {
    const tick = async (css: string): Promise<string> => {
        await draw(page, '<input type="checkbox" class="aparte-checkbox" checked><input type="checkbox" class="aparte-checkbox aparte-checkbox--primary" checked>', css);
        return page.evaluate(() => {
            const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
            return [...document.querySelectorAll('.aparte-checkbox')].map((el) => {
                paint.fillStyle = getComputedStyle(el, '::after').borderBottomColor;
                paint.fillRect(0, 0, 1, 1);
                return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).reduce((sum, v) => sum + v, 0) < 200 ? 'dark' : 'light';
            }).join(' ');
        });
    };
    expect(await tick('')).toBe('light light');
    expect(await tick(':root { --aparte-primary: #facc15; }')).toBe('dark dark');
    expect(await tick(':root { --aparte-primary: #facc15; --aparte-on-primary: #ffffff; }')).toBe('light light');
});

test('the box shows it has the focus when a question takes it from somebody typing', async ({ page }) => {
    await draw(page, '<div style="height:500px"><aparte-chat></aparte-chat></div>');
    const edge = () => page.evaluate(() => getComputedStyle(document.querySelector('.aparte-composer-shell')!).borderTopColor);
    await page.locator('.aparte-ci-editor').click();
    await page.keyboard.type('I was');
    const typing = await edge();
    await page.evaluate(async () => {
        (window as unknown as { A: { requestUserInput(request: object): Promise<unknown> } }).A.requestUserInput({ message: 'Which one?', target: document.querySelector('aparte-chat'), schema: { type: 'enum', options: [{ value: 'x', label: 'One' }] } }).catch(() => {});
        await new Promise((done) => setTimeout(done, 80));
    });
    expect(await page.evaluate(() => document.activeElement?.classList.contains('aparte-elic-panel')), 'the panel holds it').toBe(true);
    expect(await edge()).toBe(typing);
    await page.locator('.aparte-elic-option').first().getByRole('button').focus();
    expect(await edge(), 'an answer has a ring of its own').not.toBe(typing);
});

test('the Stop of an app stays in the row while an approval waits', async ({ page }) => {
    await draw(page, '<div style="height:500px"><aparte-chat composer-layout="inline"></aparte-chat></div>');
    await page.evaluate(async () => {
        document.querySelector('.aparte-composer-row')!.append(document.createElement('aparte-composer-cancel'));
        (window as unknown as { A: { requestUserInput(request: object): Promise<unknown> } }).A.requestUserInput({ kind: 'approval', message: 'Allow it?', target: document.querySelector('aparte-chat'), options: [{ value: 'y', label: 'Yes', tone: 'affirm' }, { value: 'n', label: 'No', tone: 'deny' }] }).catch(() => {});
        await new Promise((done) => setTimeout(done, 80));
    });
    await expect(page.locator('.aparte-elic-panel')).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('aparte-composer-cancel')!).display)).not.toBe('none');
});

test('a component in a reply keeps what it says when it has nothing', async ({ page }) => {
    await draw(page, '<div style="height:500px"><aparte-chat></aparte-chat></div>');
    const shown = await page.evaluate(async () => {
        (document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void }).appendMessage({ id: 'r', role: 'assistant', content: 'A table' });
        document.querySelector('.aparte-content')!.innerHTML = '<x-table><p slot="empty-state">No rows</p></x-table>';
        await new Promise((done) => setTimeout(done, 30));
        return getComputedStyle(document.querySelector('x-table [slot]')!).display;
    });
    expect(shown).not.toBe('none');
});

test('four variables put a person back at the start, their picture with them', async ({ page }) => {
    await draw(page, '<div style="height:500px"><aparte-chat></aparte-chat></div>', 'aparte-chat { --aparte-message-user-align: flex-start; --aparte-message-user-header: flex; --aparte-message-user-max-width: 100%; --aparte-message-user-direction: row; }');
    const read = await page.evaluate(async () => {
        const { aparteGlobalConfig } = (window as unknown as { A: { aparteGlobalConfig: { setAvatarProvider(p: object): void } } }).A;
        aparteGlobalConfig.setAvatarProvider({ render: (_role: string, host: HTMLElement) => { host.textContent = 'MA'; } });
        (document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void }).appendMessage({ id: 'u', role: 'user', content: 'Hello' });
        await new Promise((done) => setTimeout(done, 60));
        const at = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return { picture: at('.aparte-message .aparte-avatar').right, words: at('.aparte-message .aparte-content').left };
    });
    expect(read.picture, 'there is a picture').toBeGreaterThan(20);
    expect(read.picture).toBeLessThanOrEqual(read.words);
});
