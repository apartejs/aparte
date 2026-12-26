import { expect, test, type Locator, type Page } from '@playwright/test';
import { APARTE_ICON_GLYPHS } from '../../packages/core/src/icons/glyphs';
import { gatedViolations, settleTransitions } from '../helpers/axe.js';
import { limits } from '../kit/limits';
import { askToDelete, openChat, openModels, openRowMenu } from '../kit/open';

/**
 * What a person sees of a chat drawn by the components of an app: it reads, it fits a phone, and
 * one row has icons of one family. Light and dark, on the real chat (`e2e/kit/realchat.ts`).
 */

test.use({ viewport: { width: 1100, height: 800 } });

const MODES = [['light', ''], ['dark', 'dark']] as const;

/** The contrast of the words of an element with what is painted under them, its own ground included. */
const contrast = (words: Locator): Promise<number> => words.evaluate((el) => {
    const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
    const lay = (color: string): number[] => {
        paint.fillStyle = color;
        paint.fillRect(0, 0, 1, 1);
        return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb: number[]): number => {
        const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const grounds: string[] = [];
    for (let at: Element | null = el; at; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor);
    let ground = lay('#fff');
    for (const color of grounds) ground = lay(color);
    const [a, b] = [light(ground), light(lay(getComputedStyle(el).color))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
});

/** What axe holds against what is open: the page underneath, behind its veil, is another test's (`kit-gestures`). */
const scan = async (page: Page, open: string): Promise<string[]> =>
    (await gatedViolations(page, open)).map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.summary}`).join(' | ')}`);

for (const [mode, query] of MODES) {
    test(`[app] ${mode}: the answer that deletes reads, in the menu and in the question`, async ({ page }) => {
        await openChat(page, query);
        await openRowMenu(page, 'c3');
        const entry = page.getByRole('menuitem', { name: /^Delete/ });
        await settleTransitions(page);
        expect.soft(await contrast(entry), 'the entry of the menu').toBeGreaterThanOrEqual(4.5);
        await entry.click();
        const answer = page.getByRole('alertdialog').getByRole('button', { name: /^Delete/ });
        await answer.waitFor();
        await settleTransitions(page);
        expect.soft(await contrast(answer), 'the button of the question').toBeGreaterThanOrEqual(4.5);
    });

    test(`[app] ${mode}: a menu, a question and a list, open, pass axe`, async ({ page }) => {
        await openChat(page, query);
        await openRowMenu(page, 'c3');
        expect.soft(await scan(page, '[role=menu]'), 'the menu').toEqual([]);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await askToDelete(page, 'c3');
        expect.soft(await scan(page, '[role=alertdialog]'), 'the question').toEqual([]);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        if (await openModels(page)) expect.soft(await scan(page, '[data-aparte-layer]'), 'the list').toEqual([]);
    });
}

for (const width of [360, 375]) {
    test(`[app] on a phone of ${width}px, the question and the list are whole, and the page does not overflow`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await openChat(page);
        const whole = async (what: Locator, name: string): Promise<void> => {
            await settleTransitions(page);
            const box = (await what.boundingBox())!;
            expect.soft(box.x, `${name}: its start`).toBeGreaterThanOrEqual(0);
            expect.soft(box.x + box.width, `${name}: its end`).toBeLessThanOrEqual(width);
        };
        const wide = (): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth);
        expect.soft(await wide(), 'the page').toBeLessThanOrEqual(width);
        await askToDelete(page, 'c1');
        await whole(page.getByRole('alertdialog'), 'the question');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        const list = await openModels(page);
        if (list) await whole(list, 'the list');
        expect.soft(await wide(), 'the page, a list open').toBeLessThanOrEqual(width);
    });
}

for (const dir of ['ltr', 'rtl'] as const) for (const [around, css] of [['in a chat', ''], ['in a card that moves', 'transform: translateX(0); overflow: hidden']] as const) {
    test(`[aparte] ${dir}, ${around}: a list opened at either edge of the window is whole, and against its button`, async ({ page }) => {
        await openChat(page, 'kit=aparte', 0);
        for (const width of [360, 768]) {
            await page.setViewportSize({ width, height: 700 });
            for (const edge of ['start', 'end']) for (const search of ['', 'searchable']) {
                await page.evaluate(([way, side, more, card]) => {
                    document.documentElement.dir = way;
                    document.getElementById('card')?.remove();
                    document.body.insertAdjacentHTML('beforeend', `<div id="card" style="position:fixed;inset-block-end:24px;inset-inline-${side}:16px;${card}">
                        <aparte-select ${more} aria-label="Model" value="a"><aparte-option value="a">GPT-6</aparte-option><aparte-option value="b">GPT-6 Luna</aparte-option></aparte-select></div>`);
                }, [dir, edge, search, css] as const);
                const button = page.locator('#card .aparte-select-trigger'), list = page.locator('#card .aparte-select-dropdown');
                await button.click();
                await settleTransitions(page);
                const [at, drawn] = [(await button.boundingBox())!, (await list.boundingBox())!];
                const name = `${width}px, at the ${edge}${search && ', with a search'}`;
                expect.soft(drawn.x, `${name}: its left`).toBeGreaterThanOrEqual(0);
                expect.soft(drawn.x + drawn.width, `${name}: its right`).toBeLessThanOrEqual(width);
                expect.soft(at.y - (drawn.y + drawn.height), `${name}: over its button`).toBeCloseTo(4, 0);
                expect.soft(Math.min(at.x + at.width, drawn.x + drawn.width) - Math.max(at.x, drawn.x), `${name}: across it`).toBeGreaterThan(at.width / 2);
                expect.soft(await list.locator('aparte-option').last().evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), `${name}: nothing cuts it`).toBe(true);
            }
        }
    });
}

/** What is written in what the kit drew and says nothing: a bracket a template let through reads as a sign of its own. */
const strayText = (page: Page): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll('aparte-composer, aparte-conversation-list, [data-aparte-role], [data-aparte-layer]')].flatMap((root) => {
    const found: string[] = [], place = document.createRange(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        // A space of no width holds a line open, and nobody reads it.
        const text = node.textContent!.replace(/\u200b/g, '').trim();
        place.selectNodeContents(node);
        // Its place on the page, and not `checkVisibility()`: a component's own tag has no box, and what it writes is there.
        if (text && !/[\p{L}\p{N}]/u.test(text) && place.getClientRects().length) found.push(text);
    }
    return found;
}));

test('[app] nothing is written that says nothing: in the message box, a menu, a question, a rename and the list', async ({ page }) => {
    await openChat(page, '', 2);
    await expect(page.locator('aparte-model-selector [data-aparte-part="trigger"]').first()).toBeVisible();
    expect.soft(await strayText(page), 'in the chat').toEqual([]);
    await openRowMenu(page, 'c1');
    expect.soft(await strayText(page), 'a menu open').toEqual([]);
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByRole('textbox', { name: 'Conversation title' }).waitFor();
    expect.soft(await strayText(page), 'a title being changed').toEqual([]);
    await page.keyboard.press('Escape');
    await askToDelete(page, 'c3');
    expect.soft(await strayText(page), 'the question').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    if (await openModels(page)) expect.soft(await strayText(page), 'the list').toEqual([]);
});

/** Core's own drawings, by what is inside their SVG: an icon the app gives aparté wears the same class. */
const CORE_ICONS = Object.values(APARTE_ICON_GLYPHS);
/** The parts of what the kit drew that show an icon of core's. */
const coreIcons = (page: Page, within: string): Promise<string[]> => page.evaluate(([css, glyphs]) => {
    const inside = (glyph: string): string => new DOMParser().parseFromString(glyph, 'text/html').querySelector('svg')!.innerHTML;
    const core = new Set(glyphs.map(inside));
    return [...document.querySelectorAll(css)]
        .filter((root) => root.checkVisibility())
        .flatMap((root) => [...root.querySelectorAll('svg')])
        .filter((svg) => core.has(svg.innerHTML))
        .map((svg) => svg.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? 'no part');
}, [within, CORE_ICONS] as const);

test('[app] the icons of a row and of a menu are all the library’s', async ({ page }) => {
    test.skip(limits().noIcons, 'the library has no icons');
    await openChat(page);
    // An archived conversation offers the way back, with an icon of its own.
    await page.evaluate(() => {
        const { list: conversations } = window.realchat;
        conversations.conversations = conversations.conversations.map((c) => (c.id === 'c2' ? { ...c, archivedAt: Date.now() } : c));
    });
    const rows = '.aparte-message [data-aparte-role="actions"], aparte-composer-send [data-aparte-role]';
    // There, and not seen: a row may wait for the pointer to show itself.
    await page.locator('.aparte-message [data-aparte-role="actions"] button').last().waitFor({ state: 'attached' });
    expect.soft(await coreIcons(page, rows), 'under a message and on Send').toEqual([]);
    for (const id of ['c1', 'c2']) {
        await openRowMenu(page, id);
        expect.soft(await page.getByRole('menu').first().locator('svg').count(), 'the menu has icons').toBeGreaterThan(2);
        expect.soft(await coreIcons(page, '[role=menu]'), `the menu of ${id}`).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
    }
});

test('[app] every icon core can ask a button for is drawn by the library', async ({ page }) => {
    test.skip(limits().noIcons, 'the library has no icons');
    page.setDefaultNavigationTimeout(30_000);
    await page.goto('/conformance/');
    await page.waitForFunction(() => document.documentElement.dataset['conformance'] === 'ready');
    const names = Object.keys(APARTE_ICON_GLYPHS);
    await page.evaluate((all) => { for (const icon of all) window.conformance.mount(icon, 'button', { label: icon, icon, iconOnly: true }); }, names);
    await expect(page.locator('#stage button svg')).toHaveCount(names.length);
    expect(await page.evaluate(([all, glyphs]) => {
        const inside = (glyph: string): string => new DOMParser().parseFromString(glyph, 'text/html').querySelector('svg')!.innerHTML;
        const core = new Set(glyphs.map(inside));
        return all.filter((icon) => core.has(window.conformance.box(icon).querySelector('svg')!.innerHTML));
    }, [names, CORE_ICONS] as const)).toEqual([]);
});

/**
 * The number that answers a question by the keyboard: read down the end of the answers, never as a part of their words.
 * aparté's own look writes it down their start.
 */
for (const [kit, query] of [['app', ''], ['native', 'kit=native']] as const) {
    test(`[${kit}] the number of an answer is against the end of its button`, async ({ page }) => {
        await openChat(page, query, 2);
        for (const dir of ['ltr', 'rtl'] as const) {
            await page.evaluate((way) => {
                const { core, chat } = window.realchat, stop = new AbortController();
                chat.dir = way;
                window.asked = { stop, state: 'open' };
                core.requestUserInput({
                    kind: 'approval', target: chat, signal: stop.signal, message: 'Book the table?',
                    options: [{ value: 'yes', label: 'Book it', tone: 'affirm' }, { value: 'no', label: 'Not now', tone: 'deny', description: 'It stays free until noon' }],
                }).catch(() => undefined);
            }, dir);
            for (const number of ['1', '2']) {
                const button = page.locator(`.aparte-elic-panel [aria-keyshortcuts="${number}"]`), mark = button.getByText(number, { exact: true });
                await mark.waitFor();
                // In the direction the button is written in: a library may take its own from the app.
                await expect.soft.poll(() => mark.evaluate((el) => {
                    const button = el.closest('[aria-keyshortcuts]')!, at = el.getBoundingClientRect(), around = button.getBoundingClientRect();
                    return Math.round(getComputedStyle(button).direction === 'ltr' ? around.right - at.right : at.left - around.left);
                }), `${number}, ${dir}: from the number to the edge`).toBeLessThanOrEqual(24);
                expect.soft((await button.boundingBox())!.width, 'in a button wider than its words').toBeGreaterThan(200);
            }
            await page.evaluate(() => window.asked!.stop.abort());
            await expect(page.locator('.aparte-elic-panel')).toHaveCount(0);
        }
    });
}
