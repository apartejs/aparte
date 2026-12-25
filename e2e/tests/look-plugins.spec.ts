/**
 * What the plugins draw, whatever draws the chat: aparté's look, the browser's elements with core's
 * own sheet, or an app's library. No button is left to the browser's grey box, the row the keyboard
 * is on shows, and a comment is written on a diff as anywhere else.
 *
 * Runs on `vanilla-dist`, for the packages as they are published; it draws its own page.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { pluginsInPage } from '../tools/scenes.mjs';

// Read when a test runs: the list of the tests is asked for where nothing is built.
const read = (file: string): string => readFileSync(fileURLToPath(new URL(`../../packages/${file}`, import.meta.url)), 'utf8');
let js = '';
const sheets = { ours: '', core: '' };
test.beforeAll(async () => {
    js = await pluginsInPage();
    sheets.ours = read('plugins/kit/dist/index.css');
    sheets.core = read('core/dist/index.css');
});
test.use({ viewport: { width: 1200, height: 1000 } });

type Kit = 'aparte' | 'none' | 'library';
const KITS: Record<Kit, string> = { aparte: 'aparté\'s look', none: 'no kit', library: 'a library of components' };

/** An empty chat and a part of the page, drawn by one kit. */
async function open(page: Page, kit: Kit, body = '<aparte-chat style="height:420px"></aparte-chat><main style="width:760px"></main>'): Promise<void> {
    await page.setContent(`<!doctype html><html lang="en"><style>${kit === 'aparte' ? sheets.ours : sheets.core} .lib{min-height:28px;border:1px solid;border-radius:0;background:transparent;font:inherit;color:inherit}</style><body style="margin:0;background:var(--aparte-bg);font-family:var(--aparte-font-family)">${body}</body></html>`);
    await page.addScriptTag({ content: js });
    await page.evaluate((kit) => {
        type Slot = { ready(): void };
        interface Props { label: string; value: string; disabled: boolean; items: { id: string; label: string; tabId?: string; panelId?: string; disabled: boolean }[]; onAct(id?: string): void; onValue(value: string): void; onLeave(): void }
        const at = window as unknown as { A: { aparteGlobalConfig: { setKit(kit: unknown): void } }; kits: { defineKit(kit: unknown): unknown } };
        if (kit === 'aparte') return;
        if (kit === 'none') { at.A.aparteGlobalConfig.setKit(null); return; }
        /** Drawn a turn after it is asked, inside an element of its own that takes no place, as a framework does. */
        const later = (draw: (root: HTMLElement, p: Props) => void) => (box: HTMLElement, props: Props, slot: Slot) => {
            const host = box.appendChild(document.createElement('span'));
            host.style.display = 'contents';
            const root = host.appendChild(document.createElement('div'));
            let now = props, on = true;
            const paint = (): void => { queueMicrotask(() => { if (on) { draw(root, now); slot.ready(); } }); };
            paint();
            return { update(next: Props) { now = next; paint(); }, destroy() { on = false; host.remove(); } };
        };
        const button = (el: HTMLButtonElement | null, p: { label: string; disabled: boolean }, id: string, act: () => void): HTMLButtonElement => {
            const b = el ?? document.createElement('button');
            b.type = 'button'; b.className = 'lib'; b.dataset['apartePart'] = id; b.textContent = p.label; b.disabled = p.disabled; b.onclick = act;
            return b;
        };
        const row = (tab: boolean) => later((root, p) => {
            root.setAttribute('role', tab ? 'tablist' : 'toolbar'); root.setAttribute('aria-label', p.label);
            p.items.forEach((item, i) => {
                const b = button(root.children[i] as HTMLButtonElement | null ?? null, item, item.id, () => (tab ? p.onValue(item.id) : p.onAct(item.id)));
                if (tab) { b.setAttribute('role', 'tab'); b.id = item.tabId!; b.setAttribute('aria-controls', item.panelId!); b.setAttribute('aria-selected', String(item.id === p.value)); }
                if (!b.parentNode) root.append(b);
            });
        });
        at.A.aparteGlobalConfig.setKit(at.kits.defineKit({
            contract: 1, name: 'library', classes: { button: { root: 'lib' } },
            roles: {
                button: later((root, p) => { const b = button(root.querySelector('button'), p, 'root', () => p.onAct()); if (!b.parentNode) root.append(b); }),
                actions: row(false), tabs: row(true),
                field: later((root, p) => {
                    const input = root.querySelector('textarea') ?? document.createElement('textarea');
                    input.dataset['apartePart'] = 'input'; input.setAttribute('aria-label', p.label);
                    if (input.value !== p.value) input.value = p.value;
                    input.oninput = () => p.onValue(input.value);
                    if (!input.parentNode) root.append(input);
                }),
            },
        }));
    }, kit);
}

const EDIT = { path: 'src/parse.ts', before: `${Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join('\n')}\n`, after: `${Array.from({ length: 60 }, (_, i) => (i === 29 ? 'LINE 30' : `line ${i + 1}`)).join('\n')}\n` };

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#777"/></svg>';

/** Every plugin that draws a button, on one page. */
const everything = (page: Page): Promise<void> => page.evaluate((edit) => {
    const at = window as any;
    at.A.aparteGlobalConfig.setImagePolicy(['*']);
    at.artifacts.setupArtifacts({ open: true });
    at.media.setupMediaCard({ variant: 'strip' });
    at.place.setupPlaceCard();
    at.product.setupProductCard({ actions: () => [{ label: 'Compare', id: 'compare' }] });
    const main = document.querySelector('main')!;
    const diff = document.createElement('aparte-diff') as any;
    diff.setAttribute('commentable', '');
    diff.diff = edit;
    diff.hunkActions = [{ id: 'revert', label: 'Revert' }];
    const view = document.createElement('aparte-subagent-view');
    view.setAttribute('closable', '');
    const panel = document.createElement('aparte-artifact-panel') as any;
    panel.style.blockSize = '240px';
    main.append(diff, view, panel);
    const version = (index: number) => ({ documentId: 'd', index, author: 'model', messageId: 'm', segmentId: `v${index}`, mimeType: 'text/html', artifactType: 'html', content: `<p>${index}</p>` });
    panel.documents = [{ id: 'd', title: 'Page', versions: [version(1), version(2)], latest: version(2) }];
    const view2 = document.querySelector('aparte-chat-viewport') as any;
    [
        { type: 'artifact', artifactType: 'html', mimeType: 'text/html', title: 'Page', content: '<p>hi</p>', isStreaming: false },
        { type: 'card', card: 'media', variant: 'strip', data: { title: 'Trip', items: Array.from({ length: 9 }, (_, i) => ({ src: `https://pictures.example/${i}.svg`, title: `Picture ${i}` })) } },
        { type: 'card', card: 'place', data: { places: ['Casa', 'Mercado', 'Livraria', 'Jardim'].map((name) => ({ name, address: 'Porto', phone: '+351 220 000 000' })) } },
        { type: 'card', card: 'product', data: { name: 'Lamp', price: 40, currency: 'EUR', actions: [{ label: 'Buy', id: 'buy', primary: true }] } },
    ].forEach((segment, i) => view2.appendMessage({ id: `m${i}`, role: 'assistant', content: '', segments: [{ id: `s${i}`, ...segment }] }));
}, EDIT);

/** The buttons a person sees that the browser drew by itself: its grey box, its own letters, or no room for a finger. */
const bare = (page: Page): Promise<string[]> => page.evaluate(() => {
    const drawn = (el: Element): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    // A line's number and a picture are pressed too, and are drawn as what they are.
    const all = [...document.querySelectorAll<HTMLElement>('button')].filter((el) => drawn(el) && !el.matches('.aparte-diff-line__gutter, .aparte-media__tile, .aparte-media__frame, .aparte-place__media') && !el.closest('aparte-composer'));
    return all.flatMap((el) => {
        const css = getComputedStyle(el), at = el.getBoundingClientRect();
        const faults = [css.borderTopStyle === 'outset' && 'the browser\'s frame', at.height < 23.5 && `${at.height}px high`, css.fontFamily !== getComputedStyle(el.parentElement!).fontFamily && 'other letters'].filter(Boolean);
        return faults.length ? [`${el.className} "${el.getAttribute('aria-label') ?? el.textContent}": ${faults.join(', ')}`] : [];
    });
});

/** A reply with one document in it. */
const showDocument = (page: Page): Promise<void> => page.evaluate(() => {
    (document.querySelector('aparte-chat-viewport') as any).appendMessage({ id: 'm', role: 'assistant', content: '', segments: [{ id: 's', type: 'artifact', artifactType: 'html', mimeType: 'text/html', title: 'Page', content: '<p>hi</p>', isStreaming: false }] });
});

// The page of the panel says a button is hidden this way; an app's own components keep their own keyboard.
for (const kit of ['aparte', 'none'] as const) {
    test(`the arrows pass over Download when an app hides it, with ${KITS[kit]}`, async ({ page }) => {
        await open(page, kit, "<style>[data-aparte-part='download'] { display: none }</style><aparte-chat style=\"height:420px\"></aparte-chat>");
        await page.evaluate(() => { (window as any).artifacts.setupArtifacts({ open: true }); });
        await showDocument(page);
        const button = (name: string | RegExp) => page.locator('.aparte-segment-artifact-card').getByRole('button', { name });
        await button('Copy').focus();
        await page.keyboard.press('ArrowRight');
        await expect(button(/^Open/)).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(button('Copy')).toBeFocused();
    });
}

for (const kit of Object.keys(KITS) as Kit[]) {
    test(`no button of a plugin is a bare one, with ${KITS[kit]}`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (error) => errors.push(String(error)));
        await page.route('https://pictures.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: PICTURE }));
        await open(page, kit);
        await everything(page);
        await expect(page.getByRole('tab', { name: 'Preview' })).toHaveCount(2);
        await page.locator('aparte-diff').getByRole('button', { name: 'Line 27' }).click();
        await expect(page.getByRole('textbox', { name: 'Comment on line 27' })).toBeVisible();
        expect(await page.locator('main button, aparte-chat-bubble button').count(), 'the page is full of them').toBeGreaterThan(20);
        expect(await bare(page)).toEqual([]);

        // The tabs of a document stand on the row of its title, with the buttons after them.
        for (const [where, title] of [['.aparte-segment-artifact-card', '.aparte-art-card__title'], ['aparte-artifact-panel', '.aparte-art-panel__title']] as const) {
            const row = await page.locator(where).first().evaluate((el, title) => {
                const at = (one: Element) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return { left, right, middle: (top + bottom) / 2 }; };
                const named = (role: string, name: string) => [...el.querySelectorAll(`button${role}`)].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
                return { title: at(el.querySelector(title)!), preview: at(named('[role="tab"]', 'Preview')), copy: at(named('', 'Copy')) };
            }, title);
            expect(Math.abs(row.preview.middle - row.title.middle), `${where}: on its row`).toBeLessThanOrEqual(2);
            expect(row.preview.left, `${where}: after its title`).toBeGreaterThanOrEqual(row.title.left);
            expect(row.copy.left, `${where}: before Copy`).toBeGreaterThanOrEqual(row.preview.right);
        }

        // The lightbox runs to its edges, over a page that steps back, and closes from outside.
        await page.locator('.aparte-media__tile').first().click();
        const lightbox = page.locator('dialog.aparte-media__lightbox');
        await expect(lightbox).toBeVisible();
        expect(await bare(page)).toEqual([]);
        const seen = await lightbox.evaluate((el) => ({ veil: getComputedStyle(el, '::backdrop').backgroundColor, room: el.getBoundingClientRect().width - el.querySelector('.aparte-media__lb-body')!.getBoundingClientRect().width }));
        expect(seen.veil).not.toMatch(/rgba\(0, 0, 0, 0(\.1)?\)/);
        expect(seen.room).toBeLessThanOrEqual(3);
        await page.mouse.click(8, 8);
        await expect(lightbox).toBeHidden();
        expect(errors).toEqual([]);
    });

    test(`the list "/" opens shows the row the keyboard is on, with ${KITS[kit]}`, async ({ page }) => {
        await open(page, kit, '<div style="height:500px"></div><aparte-composer style="display:block;width:700px;margin:auto"><aparte-triggers></aparte-triggers><aparte-composer-input></aparte-composer-input></aparte-composer>');
        await page.evaluate(() => {
            (document.querySelector('aparte-triggers') as unknown as { triggers: object[] }).triggers = [{ char: '/', at: 'message', items: [
                { id: 'a', label: 'Compact', description: 'Shorten the conversation', badge: 'New' }, { id: 'b', label: 'Model', children: [{ id: 'c', label: 'Small' }] }, { id: 'd', label: 'Export' },
            ] }];
        });
        await page.locator('.aparte-ci-editor').click();
        await page.keyboard.type('/');
        const rows = page.getByRole('option');
        await expect(rows).toHaveCount(3);
        const grounds = () => rows.evaluateAll((all) => all.map((row) => getComputedStyle(row).backgroundColor));
        await expect.poll(async () => { const [first, second, third] = await grounds(); return first !== second && second === third; }).toBe(true);
        await page.keyboard.press('ArrowDown');
        await expect.poll(async () => { const [first, second, third] = await grounds(); return first !== second && first === third; }).toBe(true);
        // A list, and not lines on the page: a ground, a frame, and room for each row.
        const list = await page.getByRole('listbox').first().evaluate((el) => { const css = getComputedStyle(el); return { ground: css.backgroundColor, frame: css.borderTopWidth, rows: [...el.querySelectorAll('[role="option"]')].map((row) => row.getBoundingClientRect().height) }; });
        expect(list.ground).not.toBe('rgba(0, 0, 0, 0)');
        expect(parseFloat(list.frame)).toBeGreaterThan(0);
        for (const height of list.rows) expect(height).toBeGreaterThanOrEqual(24);
        // The badge ends the row, and the way into a list ends its own.
        const edges = await rows.evaluateAll((all) => all.slice(0, 2).map((row) => row.getBoundingClientRect().right - row.lastElementChild!.getBoundingClientRect().right));
        for (const gap of edges) expect(gap).toBeLessThan(20);
    });

    // Copy, Download and Open are asked of the kit; on one line, Open is the card's own.
    for (const how of [true, 'line'] as const) {
        test(`Close gives the focus back to the Open that showed ${how === 'line' ? 'a document on one line' : 'the document'}, with ${KITS[kit]}`, async ({ page }) => {
            await open(page, kit, '<aparte-chat style="height:420px"></aparte-chat><aparte-artifact-panel style="display:none"></aparte-artifact-panel>');
            await page.evaluate((how) => {
                const at = window as any;
                at.artifacts.setupArtifacts({ open: how });
                const chat = document.querySelector('aparte-chat') as any, panel = document.querySelector('aparte-artifact-panel') as any;
                at.panel.connectArtifactPanel({ chat, panel, onOpen: () => { panel.style.display = 'block'; }, onClose: () => { panel.style.display = 'none'; } });
            }, how);
            await showDocument(page);
            const card = page.locator('.aparte-segment-artifact-card'), panel = page.locator('aparte-artifact-panel');
            await expect(card.getByRole('button')).toHaveCount(how === 'line' ? 1 : 3);
            await card.getByRole('button', { name: /^Open/ }).click();
            await expect(panel).toBeVisible();
            await panel.getByRole('button', { name: 'Close' }).click();
            await expect(panel).toBeHidden();
            await expect(card.getByRole('button', { name: /^Open/ })).toBeFocused();
        });
    }

    test(`a comment on a diff is written in its field, with ${KITS[kit]}`, async ({ page }) => {
        // The view is in a window of the app, which closes on an Escape nobody took.
        await open(page, kit, '<dialog style="width:900px;height:600px;overflow:auto"><aparte-diff commentable></aparte-diff></dialog>');
        await page.evaluate((edit) => {
            const diff = document.querySelector('aparte-diff') as unknown as HTMLElement & { diff: object };
            const said: string[] = ((window as unknown as { said: string[] }).said = []);
            diff.diff = edit;
            diff.addEventListener('aparte-diff-comment', (event) => { const { startLine, endLine, text } = (event as CustomEvent<{ startLine: number; endLine: number; text: string }>).detail; said.push(`${startLine}-${endLine} ${text}`); });
            document.querySelector('dialog')!.showModal();
        }, EDIT);
        const line = (n: number) => page.getByRole('button', { name: `Line ${n}`, exact: true });
        const field = page.getByRole('textbox');
        // The last line shown stands at the bottom of the window: its field comes in sight.
        await page.getByRole('button', { name: 'Show 26 unchanged lines' }).click();
        await page.locator('dialog').evaluate((el) => { el.style.height = '320px'; });
        await line(20).evaluate((el) => el.scrollIntoView({ block: 'end' }));
        await line(20).click();
        await expect(field).toBeFocused();
        await expect(field).toBeInViewport({ ratio: 1 });
        await page.keyboard.type('Why');
        await line(22).click({ modifiers: ['Shift'] });
        await expect(field).toBeFocused();
        await expect(field).toHaveAccessibleName('Comment on lines 20–22');
        await expect(field).toHaveValue('Why');
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.type('here?');
        await page.keyboard.press('Control+Enter');
        expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual(['20-22 Why\nhere?']);
        await expect(field).toHaveCount(0);
        await expect(line(22)).toBeFocused();

        // Escape closes the field, from it and from its buttons, and the window stays.
        for (const from of ['the field', 'Cancel']) {
            await page.keyboard.press('Enter');
            await expect(field).toBeFocused();
            // Given, not tabbed to: Safari passes over buttons.
            if (from !== 'the field') await page.getByRole('button', { name: from }).focus();
            await page.keyboard.press('Escape');
            await expect(field).toHaveCount(0);
            await expect(line(22)).toBeFocused();
        }
        await expect(page.locator('dialog')).toBeVisible();
        // A comment in Arabic starts from the right, in an English page.
        await page.keyboard.press('Enter');
        await expect(field).toBeFocused();
        await page.keyboard.type('لماذا');
        expect(await field.evaluate((el) => getComputedStyle(el).unicodeBidi)).toBe('plaintext');
    });
}
