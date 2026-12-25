/**
 * A chat laid out in a word: `composer-layout` places the message box, `message-layout` the messages.
 * What a layout promises holds whatever draws the chat, so the page is the kits' own (`e2e/kit/realchat.ts`):
 * the browser's elements, aparté's look, and an app's library; from a phone to a wide page, both ways of reading.
 */
import { expect, test, type Page } from '@playwright/test';
import type {} from '../kit/realchat';

const KITS = ['native', 'aparte', 'app'] as const;
type Kit = (typeof KITS)[number];
const WIDTHS = [320, 375, 520, 760, 1100];

interface Layout { box?: string; messages?: string; width?: number; dir?: 'ltr' | 'rtl' }

/** The page of a kit, its chat alone in it, over the whole width. */
async function open(page: Page, kit: Kit): Promise<void> {
    await page.goto(kit === 'app' ? '/' : `/?kit=${kit}`);
    await page.waitForFunction(() => document.documentElement.dataset['realchat'] === 'ready');
    // A place is read as soon as the layout is set: nothing glides there, and a message off the screen is laid out too.
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; } aparte-chat-bubble { content-visibility: visible !important; }' });
    await page.evaluate(async () => {
        const { chat, column, load } = window.realchat;
        const grid = chat.parentElement!;
        column.style.display = 'none';
        grid.style.display = 'block';
        chat.style.height = '100vh';
        // The shadcn and Material pages have their picker in a toolbar; the bare element's is laid in one here.
        if (!chat.querySelector('aparte-composer-toolbar')) {
            const bar = document.createElement('aparte-composer-toolbar');
            chat.querySelector('aparte-composer-send')!.before(bar);
            bar.append(chat.querySelector('aparte-model-selector')!);
        }
        await load(4);
    });
}

/**
 * Puts the chat in a layout. The order of the parts is the component's to write, in each wrapper's own
 * test; it is written by hand here, so that one page measures the sheet on every kit.
 */
async function lay(page: Page, { box = 'inline', messages, width, dir = 'ltr' }: Layout): Promise<void> {
    if (width) await page.setViewportSize({ width, height: 700 });
    await page.evaluate(async ({ box, messages, dir }) => {
        document.documentElement.dir = dir;
        const { chat } = window.realchat;
        const root = chat.querySelector('.aparte-chat-container') ?? chat;
        root.setAttribute('composer-layout', box);
        if (messages) root.setAttribute('message-layout', messages); else root.removeAttribute('message-layout');
        const [shell, row, field, bar, send] = ['.aparte-composer-shell', '.aparte-composer-row', 'aparte-composer-input', 'aparte-composer-toolbar', 'aparte-composer-send'].map((s) => chat.querySelector<HTMLElement>(s)!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
        if (box === 'stacked' || box === 'dock') { if (field.parentElement !== shell) row.before(field); }
        else if (field.parentElement !== row) row.prepend(field);
        if (box === 'under') { if (bar.parentElement === row) shell.after(bar); }
        else if (bar.parentElement !== row) send.before(bar);
        for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
    }, { box, messages: messages ?? null, dir });
}

/** Where the parts of the box are, in the order Tab meets them. */
const parts = (page: Page) => page.evaluate(() => {
    const { chat } = window.realchat;
    const at = (el: Element) => { const { left, right, top, bottom, width } = el.getBoundingClientRect(); return { left, right, top, bottom, width }; };
    const shell = chat.querySelector('.aparte-composer-shell')!, css = getComputedStyle(shell);
    const met = [...chat.querySelectorAll('aparte-composer .aparte-ci-editor, aparte-composer aparte-model-selector [data-aparte-part="trigger"], aparte-composer aparte-composer-send button')]
        .filter((el) => el.getClientRects().length)
        .map((el) => ({ name: el.matches('.aparte-ci-editor') ? 'text' : el.closest('aparte-model-selector') ? 'bar' : 'send', ...at(el) }));
    return {
        met: met.filter((one, i) => met.findIndex((other) => other.name === one.name) === i),
        shell: at(shell), chat: at(chat), composer: at(chat.querySelector('aparte-composer')!),
        frame: css.borderTopColor !== 'rgba(0, 0, 0, 0)' && parseFloat(css.borderTopWidth) > 0,
        spills: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
});

for (const kit of KITS) {
    for (const box of ['inline', 'stacked', 'under', 'dock'] as const) {
        test(`[${kit}] the box, ${box}: read in the order Tab goes, whole at every width, from left and from right`, async ({ page }) => {
            await open(page, kit);
            for (const dir of ['ltr', 'rtl'] as const) for (const width of WIDTHS) {
                await lay(page, { box, width, dir });
                const { met, shell, chat, composer, frame, spills } = await parts(page), where = `${width}px, ${dir}`;
                const part = Object.fromEntries(met.map((one) => [one.name, one]));
                expect(met.map((one) => one.name), where).toEqual(box === 'under' ? ['text', 'send', 'bar'] : ['text', 'bar', 'send']);
                expect(spills, where).toBe(false);
                const start = (one: { left: number; right: number }): number => (dir === 'ltr' ? one.left : -one.right);
                for (let i = 1; i < met.length; i++) {
                    const [before, after] = [met[i - 1]!, met[i]!], oneLine = after.top < before.bottom - 4 && after.bottom > before.top + 4;
                    expect(oneLine ? start(after) >= start(before) : after.top >= before.top, `${before.name}, then ${after.name}: ${where}`).toBe(true);
                }
                expect(part['text']!.width, where).toBeGreaterThanOrEqual(150);
                for (const one of met.filter(({ name }) => name !== 'bar' || box !== 'under')) {
                    expect(one.left, `${one.name} is in the box: ${where}`).toBeGreaterThanOrEqual(shell.left - 0.5);
                    expect(one.right, `${one.name} is in the box: ${where}`).toBeLessThanOrEqual(shell.right + 0.5);
                }
                expect(dir === 'ltr' ? shell.right - part['send']!.right : part['send']!.left - shell.left, `Send ends the box: ${where}`).toBeLessThanOrEqual(16);
                if (box === 'under') expect(part['bar']!.top, `the bar is under the box: ${where}`).toBeGreaterThanOrEqual(shell.bottom);
                // Docked, the box is the bottom of the chat, from one side to the other.
                expect(frame, where).toBe(box !== 'dock');
                if (box === 'dock') for (const side of ['left', 'right', 'bottom'] as const) expect(Math.abs(composer[side] - chat[side]), `${side}: ${where}`).toBeLessThanOrEqual(1);
            }
        });
    }

    test(`[${kit}] an approval takes the whole box, whatever its layout, and gives it back`, async ({ page }) => {
        await open(page, kit);
        for (const box of ['under', 'dock']) for (const width of [375, 760]) {
            await lay(page, { box, width });
            await page.evaluate(() => {
                const { core, chat } = window.realchat;
                void core.requestUserInput({ message: 'Run delete_file?', kind: 'approval', options: [{ value: 'yes', label: 'Yes, once', tone: 'affirm' }, { value: 'no', label: 'No', tone: 'deny' }], target: chat }).catch(() => {});
            });
            await expect(page.getByRole('button', { name: /^Yes, once/ })).toBeVisible();
            const { met, shell } = await parts(page);
            expect(met.map((one) => one.name), 'what is beside it steps aside').not.toContain('bar');
            expect(await page.locator('[data-aparte-panel]').evaluate((el) => el.getBoundingClientRect().width), `${box}, ${width}px`).toBeGreaterThanOrEqual(shell.width - 40);
            await page.getByRole('button', { name: /^No/ }).click();
            await expect(page.locator('aparte-composer .aparte-ci-editor')).toBeVisible();
            await expect.poll(async () => (await parts(page)).met.length).toBe(3);
        }
    });

    test(`[${kit}] messages in bubbles: one on each side, and the reply leaves room for the other`, async ({ page }) => {
        await open(page, kit);
        for (const dir of ['ltr', 'rtl'] as const) for (const width of WIDTHS) {
            await lay(page, { messages: 'bubbles', width, dir });
            const seen = await said(page), where = `${width}px, ${dir}`;
            for (const { role, words, column, drawn } of seen) {
                expect(drawn, `${role} has a bubble: ${where}`).toBe(true);
                const atStart = dir === 'ltr' ? words.left - column.left : column.right - words.right, atEnd = dir === 'ltr' ? column.right - words.right : words.left - column.left;
                expect(role === 'user' ? atEnd : atStart, `${role} is on its side: ${where}`).toBeLessThanOrEqual(1);
                expect(words.width / column.width, `${role}: ${where}`).toBeLessThanOrEqual(0.93);
            }
        }
    });

    test(`[${kit}] messages in a log: who and when in a margin, the words of both on one edge, and over them on a phone`, async ({ page }) => {
        await open(page, kit);
        for (const dir of ['ltr', 'rtl'] as const) for (const width of WIDTHS) {
            await lay(page, { messages: 'log', width, dir });
            const seen = await said(page), where = `${width}px, ${dir}`;
            const edge = (one: { left: number; right: number }): number => (dir === 'ltr' ? one.left : -one.right);
            for (const one of seen) {
                expect(Math.abs(edge(one.words) - edge(seen[0]!.words)), `one edge: ${where}`).toBeLessThanOrEqual(0.5);
                expect(one.drawn, `no box around the words: ${where}`).toBe(false);
                expect([one.name, one.hour].every((text) => text.length > 1), `${one.role} is named, with the hour: ${where}`).toBe(true);
                if (width > 640) {
                    expect(dir === 'ltr' ? one.who.right <= one.words.left : one.who.left >= one.words.right, `in the margin: ${where}`).toBe(true);
                    expect(Math.abs(one.who.top - one.words.top), `on the first line: ${where}`).toBeLessThanOrEqual(8);
                } else {
                    expect(one.who.bottom, `over the words: ${where}`).toBeLessThanOrEqual(one.words.top + 1);
                    expect(Math.abs(edge(one.who) - edge(one.words)), `on their edge: ${where}`).toBeLessThanOrEqual(0.5);
                }
            }
        }
    });

    test(`[${kit}] in a log the ink of a bubble leaves with it, and an avatar moves no words`, async ({ page }) => {
        await open(page, kit);
        await page.evaluate(() => {
            const { chat, config } = window.realchat;
            chat.style.setProperty('--aparte-message-content-bg-user', 'rgb(10, 40, 90)');
            chat.style.setProperty('--aparte-message-content-text-user', 'rgb(255, 255, 255)');
            config.setAvatarProvider({ render: (role, host) => { if (role === 'assistant') host.textContent = 'A'; } });
        });
        await lay(page, { messages: 'bubbles', width: 760 });
        expect((await said(page))[0]!.ink).toBe('rgb(255, 255, 255)');
        for (const width of [760, 375]) {
            await lay(page, { messages: 'log', width });
            const seen = await said(page);
            expect(new Set(seen.map((one) => one.ink)).size, 'one ink for both').toBe(1);
            expect(seen[0]!.ink).not.toBe('rgb(255, 255, 255)');
            for (const one of seen) expect(Math.abs(one.words.left - seen[0]!.words.left), `${width}px`).toBeLessThanOrEqual(0.5);
        }
    });

    test(`[${kit}] what a toolbar under a floating box opens can be pressed, and the thread does not show through it`, async ({ page }) => {
        await open(page, kit);
        await lay(page, { box: 'under', width: 760 });
        await page.evaluate(() => {
            const { chat } = window.realchat;
            (chat.querySelector('.aparte-chat-container') ?? chat).setAttribute('overlay-composer', '');
            chat.querySelector('aparte-composer-toolbar')!.insertAdjacentHTML('beforeend', '<aparte-select id="mode" aria-label="Mode" value="ask"><aparte-option value="ask">Ask first</aparte-option><aparte-option value="plan">Plan</aparte-option><aparte-option value="auto">Go on alone</aparte-option></aparte-select>');
        });
        await page.locator('#mode .aparte-select-trigger').click();
        await expect(page.locator('#mode aparte-option').first()).toBeVisible();
        const under = await page.locator('#mode aparte-option').evaluateAll((all) => all.map((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return !!document.elementFromPoint(left + width / 2, top + height / 2)?.closest('#mode'); }));
        expect(under, 'each entry is on top').toEqual([true, true, true]);
        const ground = await page.locator('aparte-composer-toolbar').evaluate((el) => ['', '::before'].map((part) => getComputedStyle(el, part || undefined).backgroundColor).filter((one) => one !== 'rgba(0, 0, 0, 0)'));
        expect(ground, 'the bar has a ground').toHaveLength(1);
    });

    test(`[${kit}] a docked box says that a file can be dropped`, async ({ page }) => {
        await open(page, kit);
        await lay(page, { box: 'dock', width: 760 });
        await page.locator('aparte-composer').evaluate((el) => el.classList.add('aparte-is-dragover'));
        const [style, color] = await page.locator('.aparte-composer-shell').evaluate((el) => { const css = getComputedStyle(el); return [css.borderTopStyle, css.borderTopColor]; });
        expect(style).toBe('dashed');
        expect(color).not.toBe('rgba(0, 0, 0, 0)');
    });

    test(`[${kit}] the weight and the grounds an app gives are the ones drawn`, async ({ page }) => {
        await open(page, kit);
        await page.evaluate(() => { window.realchat.chat.style.fontWeight = '300'; });
        await lay(page, { width: 760 });
        expect((await said(page)).map((one) => one.weight), 'saying nothing').toEqual(['300', '300', '300', '300']);
        await page.evaluate(() => {
            for (const role of ['user', 'assistant']) window.realchat.chat.style.setProperty(`--aparte-message-content-bg-${role}`, 'linear-gradient(135deg, rgb(79, 70, 229), rgb(147, 51, 234))');
        });
        await lay(page, { messages: 'bubbles', width: 760 });
        for (const { role, grounds } of await said(page)) expect(grounds, role).toContain('rgb(79, 70, 229)');
    });

    test(`[${kit}] a log leaves alone what is not a message of ours: an avatar of the app's, a shell of its own`, async ({ page }) => {
        await open(page, kit);
        await page.evaluate(async () => {
            const { chat, config, load } = window.realchat;
            (chat.querySelector('.aparte-chat-container') ?? chat).insertAdjacentHTML('afterbegin', '<p id="who" style="margin:0"><span class="aparte-avatar">MD</span><b>Marie Dupont</b></p>');
            chat.style.setProperty('--aparte-message-content-bg-user', 'rgb(10, 40, 90)');
            chat.style.setProperty('--aparte-message-content-text-user', 'rgb(255, 255, 255)');
            config.setBubbleShellRenderer(({ role }) => `<div class="aparte-message" data-role="${role}"><div class="aparte-message-content"><div class="aparte-segments"></div><div class="aparte-content"></div></div></div>`);
            await load(0);
            await load(2);
        });
        await lay(page, { messages: 'log', width: 760 });
        const [avatar, name] = await page.locator('#who > *').evaluateAll((all) => all.map((one) => { const { left, right } = one.getBoundingClientRect(); return { left, right }; }));
        expect(name!.left, 'its name is beside it').toBeGreaterThanOrEqual(avatar!.right - 0.5);
        const mine = (await said(page))[0]!;
        expect([mine.grounds, mine.ink], 'the box stays, and its ink with it').toEqual(['rgb(10, 40, 90)', 'rgb(255, 255, 255)']);
    });

    test(`[${kit}] in the margin of a log a long name stays in its place, and the line under the thread starts with the words`, async ({ page }) => {
        await open(page, kit);
        await page.evaluate(() => {
            const { chat, config } = window.realchat;
            config.setAvatarProvider({ render: (_role, host) => { host.textContent = 'M'; } });
            chat.querySelector('aparte-chat-viewport')!.insertAdjacentHTML('afterend', '<aparte-chat-status id="line" visible text="Reading the file"></aparte-chat-status>');
            for (const bubble of chat.querySelectorAll('aparte-chat-bubble')) bubble.setAttribute('name', 'Marie-Christine Vandenbroucke');
        });
        for (const width of [900, 375]) {
            await lay(page, { messages: 'log', width });
            const seen = await said(page);
            for (const one of seen) {
                expect(one.who.left, `${width}px: past the avatar`).toBeGreaterThanOrEqual(one.avatar!.right);
                if (width > 700) expect(one.who.right, 'before the words').toBeLessThanOrEqual(one.words.left);
                else expect(one.who.bottom, 'over the words').toBeLessThanOrEqual(one.words.top + 1);
            }
            const line = await page.locator('#line .aparte-status-content').evaluate((el) => el.getBoundingClientRect().left);
            // Out of the thread it has not the air a wrapper gives its sides: near the words, not a margin away.
            expect(Math.abs(line - seen[0]!.words.left), `${width}px`).toBeLessThanOrEqual(30);
        }
    });

    test(`[${kit}] "reply" is what a chat that says nothing draws`, async ({ page }) => {
        await open(page, kit);
        await lay(page, { width: 760 });
        const plain = await said(page);
        await lay(page, { messages: 'reply', width: 760 });
        expect(await said(page)).toEqual(plain);
    });
}

/** Each message on screen: where its words are, and who said them. */
function said(page: Page) {
    return page.evaluate(() => {
        const at = (el: Element) => { const { left, right, top, bottom, width } = el.getBoundingClientRect(); return { left, right, top, bottom, width }; };
        return [...window.realchat.chat.querySelectorAll('aparte-chat-bubble .aparte-message')].map((message) => {
            const words = message.querySelector('.aparte-message-content')!, css = getComputedStyle(words);
            const letters = document.createTreeWalker(words, NodeFilter.SHOW_TEXT, (node) => (node.textContent!.trim() && !node.parentElement!.closest('.aparte-waiting') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)).nextNode()!;
            // The name and the hour themselves, not the box they are in.
            const range = document.createRange();
            range.selectNodeContents(message.querySelector('.aparte-header') ?? message);
            const hour = message.querySelector('.aparte-timestamp'), avatar = message.querySelector('.aparte-avatar:not(:empty)');
            return {
                role: message.getAttribute('data-role')!, words: at(words), column: at(message.querySelector('.aparte-body') ?? message), who: at(range as unknown as Element), avatar: avatar && at(avatar),
                name: message.querySelector('.aparte-name')?.textContent ?? '', hour: hour && getComputedStyle(hour).opacity === '1' ? hour.textContent! : '', weight: css.fontWeight,
                // What is drawn behind the words, by the box or by a layer of it.
                grounds: [css, getComputedStyle(words, '::before')].flatMap((one) => [one.backgroundImage, one.backgroundColor]).filter((one) => one !== 'none' && one !== 'rgba(0, 0, 0, 0)' && one !== '').join(),
                drawn: css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage !== 'none' || (parseFloat(css.borderTopWidth) > 0 && css.borderTopColor !== 'rgba(0, 0, 0, 0)'),
                ink: getComputedStyle(letters.parentElement!).color,
            };
        });
    });
}
