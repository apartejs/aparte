import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { AparteElicitationRequest } from '@aparte/core';
import { pressToMove } from '../helpers/actions.js';
import { gatedViolations, type GatedViolation } from '../helpers/axe.js';
import { waitForStill } from '../helpers/settle.js';
import { placesInPage } from '../tools/scenes.mjs';
import { limits } from '../kit/limits';
import type { Count } from '../kit/places';
import type {} from '../kit/realchat';

/**
 * Every place of a chat where something is pressed, typed in, chosen or opened, the plugins' among them
 * (`e2e/kit/places.ts`): who draws it, then what a person does there. `kit-gestures.spec.ts` plays the
 * places a chat always has. A title starts with the kit it runs on, as there.
 */

declare global {
    interface Window { question?: AbortController; kitAway?: ReturnType<Window['realchat']['config']['getKit']> | null }
}

const KITS = ['native', 'aparte', 'vanilla', 'mixed', 'app'] as const;
type Kit = (typeof KITS)[number];

const test = base.extend<{ nothingComplains: void }>({
    nothingComplains: [async ({ page }, use) => {
        const heard: string[] = [];
        page.on('pageerror', (e) => heard.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') heard.push(`${m.type()}: ${m.text()}`); });
        await use();
        const { noise } = limits();
        expect(heard.filter((t) => !/ResizeObserver loop|favicon|\[JavaScript Warning:/.test(t) && !noise?.test(t)), 'no page error, no console warning').toEqual([]);
    }, { auto: true }],
});
test.use({ viewport: { width: 1500, height: 900 } });

let script: Promise<string> | null = null;
async function open(page: Page, kit: Kit, query = ''): Promise<void> {
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    await page.route('https://pictures.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#777"/></svg>' }));
    await page.goto(`${kit === 'app' ? '/?slow' : `/?kit=${kit}&slow`}${query}`);
    await page.waitForFunction(() => document.documentElement.dataset['realchat'] === 'ready');
    await page.addScriptTag({ content: await (script ??= placesInPage()) });
}
/**
 * Put, then asked about until it is there. Chrome can lose the answer it waits for itself when it clears
 * its memory just then ("Promise was collected", which Playwright reads as a page that left).
 */
async function put(page: Page, name: string): Promise<void> {
    await page.evaluate((n) => { void window.places.put(n); }, name);
    await expect.poll(() => page.evaluate(() => window.places.placed), `${name} is on the page`).toBe(name);
}

/** What the app was asked, one line an act. */
const acts = (page: Page): Promise<string[]> => page.evaluate(() => window.places.acts);
const thread = (page: Page): Locator => page.getByRole('log').first();
const composer = (page: Page): Locator => page.getByRole('textbox', { name: 'Type a message…' });
/** What the gate cares about, less the colours a library chose for its own buttons, and with no button under the mouse. */
async function violations(page: Page, within?: string): Promise<GatedViolation[]> {
    await page.mouse.move(0, 0);
    return gatedViolations(page, within, limits().ownColours);
}
const focusIsIn = (page: Page, selector: string): Promise<boolean> => page.evaluate((s) => !!document.activeElement?.closest(s), selector);
const holdsTheFocus = (at: Locator): Promise<boolean> => at.evaluate((el) => el.contains(document.activeElement));
/** Asks the person something, as an app's tool does; `null` takes the question away. */
async function ask(page: Page, request: object | null): Promise<void> {
    await page.evaluate((r) => {
        window.question?.abort();
        window.question = new AbortController();
        if (r) window.realchat.core.requestUserInput({ ...(r as AparteElicitationRequest), target: window.realchat.chat, signal: window.question.signal }).catch(() => {});
    }, request);
    if (!request) return;
    // A question takes no click for its first half second, and the tabs of some libraries let one through: it is lost.
    await page.waitForFunction(() => {
        const panel = document.querySelector('.aparte-elic-panel');
        return panel !== null && [...panel.children].every((part) => (part as HTMLElement).style.pointerEvents !== 'none');
    });
}

// ─── Who draws it ────────────────────────────────────────────────────────────

/** Goes through everything a chat opens, and reads the page each time. */
async function tour(page: Page, read: (when: string) => Promise<void>): Promise<void> {
    const menu = page.getByRole('menu').first();
    const row = page.locator('[data-conv-id="c3"]');
    const rowMenu = async (entry?: RegExp): Promise<void> => {
        await row.hover();
        await row.locator('[data-aparte-part="trigger"]').first().click();
        await expect(menu).toBeVisible();
        if (entry) await page.getByRole('menuitem', { name: entry }).first().click();
    };
    const escape = async (what: Locator): Promise<void> => { await page.keyboard.press('Escape'); await expect(what).toHaveCount(0); };
    const reply = page.locator('aparte-chat-bubble[message-id="a1"]');

    await put(page, 'everything');
    await expect(page.getByRole('button', { name: 'Previous version' })).toBeVisible();
    await read('as it stands');
    expect.soft(await violations(page), 'no serious axe violation, with everything on the page').toEqual([]);

    // A button of ours beside one of the kit, both `soft`: the same edge, when the kit gives its classes for ours.
    const [theirs, ours] = await page.evaluate(() => {
        const kit = window.realchat.config.getKit();
        if (!kit?.classes?.button && typeof kit?.roles.button !== 'object') return ['', ''];
        return ['aparte-suggestions button', '.aparte-place__action'].map((at) => { const css = getComputedStyle(document.querySelector(at)!); return `${css.borderTopWidth} ${css.borderTopStyle} ${css.borderTopColor} on ${css.backgroundColor}`; });
    });
    expect.soft(ours, 'a button of ours looks like the kit\'s').toBe(theirs);

    await rowMenu();
    await read('the menu of a conversation');
    await escape(menu);
    await rowMenu(/^Rename/);
    await expect(row.getByRole('textbox')).toBeFocused();
    await read('its name being changed');
    await escape(row.getByRole('textbox'));
    await rowMenu(/^Delete/);
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await read('the question before it goes');
    await escape(page.getByRole('alertdialog'));

    const models = page.locator('aparte-model-selector [data-aparte-part="trigger"]').first();
    if (await models.evaluate((el) => el.tagName !== 'SELECT')) {
        await models.click();
        await expect(page.getByRole('listbox').first()).toBeVisible();
        await read('the list of models');
        await escape(page.getByRole('listbox'));
        // A library gives the focus back a moment after its list has gone: taken from a card just opened, it closes it.
        await expect.poll(() => holdsTheFocus(models)).toBe(true);
    }

    // Two thousand pixels up, to messages never drawn: they take their height as they come, and the source goes up with them.
    // Clicked where it was before that, the page still blank, nothing answers.
    await reply.locator('.aparte-citation').first().scrollIntoViewIfNeeded();
    await waitForStill(page, { selector: 'aparte-chat-bubble[message-id="a1"] .aparte-citation' });
    await reply.locator('.aparte-citation').first().click();
    await expect(page.locator('.aparte-citation-card')).toBeVisible();
    await read('the card of a source');
    await escape(page.locator('.aparte-citation-card'));
    await reply.locator('[data-card="media"]').getByRole('button', { name: /Picture 0/ }).first().click();
    const pictures = page.getByRole('dialog', { name: /Picture 0|Trip/ });
    await expect(pictures).toBeVisible();
    // An app's reset takes the margin that centres a dialog. Ours slides in first.
    await expect.soft.poll(() => pictures.evaluate((el) => { const r = el.getBoundingClientRect(); return Math.round(Math.abs(r.left + r.right - innerWidth) + Math.abs(r.top + r.bottom - innerHeight)); }), 'the pictures open in the middle').toBeLessThan(6);
    await read('the pictures of a card');
    // A picture is under them: an arrow with no ground is a dark line on a dark picture.
    expect.soft(await page.locator('.aparte-media__lb-nav, .aparte-rich-card__nav').evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor).filter((c) => /^transparent$|[,/] ?0(\.\d+)?\)$/.test(c))), 'an arrow over a picture has a ground').toEqual([]);
    await escape(pictures);

    await thread(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await waitForStill(page);
    const last = page.locator('aparte-chat-bubble[message-id="a2"]');
    await last.hover();
    await last.getByRole('button', { name: 'Bad reply' }).click();
    await expect(last.getByRole('button', { name: 'Too long' })).toBeVisible();
    await read('why a reply is bad');
    await last.getByText('It is mild').first().dblclick({ position: { x: 40, y: 10 } });
    await expect(page.locator('.aparte-quote-btn')).toBeVisible();
    await read('words of a reply selected');
    await page.evaluate(() => document.getSelection()!.removeAllRanges());
    const mine = page.locator('aparte-chat-bubble[message-id="q2"]');
    await mine.hover();
    await mine.getByRole('button', { name: 'Edit' }).click();
    await expect(mine.getByRole('textbox')).toBeFocused();
    await read('a message being edited');
    await escape(mine.getByRole('textbox'));

    await page.locator('aparte-context').getByRole('button').first().click();
    await expect(page.locator('.aparte-context__action')).toBeVisible();
    await read('the gauge opened');
    await escape(page.locator('.aparte-context__action').and(page.locator(':visible')));
    await page.locator('aparte-diff').getByRole('button', { name: 'Line 27' }).click();
    await expect(page.locator('aparte-diff').getByRole('textbox')).toBeFocused();
    await read('a comment on a diff');
    await escape(page.locator('aparte-diff').getByRole('textbox'));
    await page.getByRole('button', { name: 'Open the chat' }).click();
    await expect(page.getByRole('button', { name: 'Expand the chat' })).toBeVisible();
    await read('the launcher opened');
    await page.locator('aparte-launcher').evaluate((el) => el.remove());

    await composer(page).click();
    await page.keyboard.type('/');
    await expect(page.locator('aparte-triggers [role="option"]').first()).toBeVisible();
    await read('the list of "/"');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backspace');

    await ask(page, { message: 'A few things', schema: { type: 'object', properties: {
        days: { type: 'enum', multiple: true, title: 'Which days?', header: 'Days', options: [{ value: 'mo', label: 'Monday' }, { value: 'tu', label: 'Tuesday' }] },
        city: { type: 'enum', title: 'Which city?', header: 'City', options: [{ value: 'li', label: 'Lille' }, { value: 'ly', label: 'Lyon' }] },
        note: { type: 'string', title: 'A note', header: 'Note' },
    } } });
    for (const tab of ['Days', 'City', 'Note']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
        await read(`a question: ${tab}`);
    }
    await ask(page, null);
    await expect(page.getByRole('tab', { name: 'Note' })).toHaveCount(0);
    await page.evaluate(() => { window.realchat.showToast('Done', { target: window.realchat.chat, timeout: 0 }); });
    await read('a notice');

    await page.evaluate(() => {
        window.realchat.config.setQueueWhileStreaming(true);
        window.realchat.chat.querySelector('aparte-composer-send')!.before(document.createElement('aparte-composer-cancel'));
    });
    for (const text of ['Hello', 'And then']) {
        await composer(page).click();
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
    }
    await expect(page.getByRole('toolbar', { name: 'And then' })).toBeVisible();
    await read('a reply being written, a message that waits');
    await clear(page);
    await put(page, 'document on a line');
    await expect(page.getByRole('button', { name: /^Open: / })).toBeVisible();
    await read('a document on one line');
}

const COUNTED = 'whatever is pressed, typed in or opened';
async function counted(page: Page): Promise<void> {
    const seen = new Set<string>();
    /** Said once, with where it was first met. */
    const strangers: Record<string, string> = {}, undressed: Record<string, string> = {};
    try {
        await tour(page, async (when) => {
            const now: Count = await page.evaluate(() => window.places.count());
            for (const what of now.seen) seen.add(what);
            for (const one of now.strangers) strangers[one] ??= when;
            for (const one of now.undressed) undressed[one] ??= when;
        });
    } finally {
        expect.soft(strangers, 'drawn by nobody we know: ask for a role, or say why on the list of places.ts').toEqual({});
        expect.soft(undressed, 'a class of our kit, on a page that wears another').toEqual({});
    }
    // The tour went everywhere: every line of the list was met, and every role.
    const ours = await page.evaluate(() => window.places.ours);
    expect.soft(ours.filter((line) => !seen.has(line)), 'on the list, and nowhere on the page').toEqual([]);
    expect.soft(['button', 'actions', 'menu', 'dialog', 'field', 'choice', 'select', 'tabs'].filter((role) => !seen.has(role)), 'a role nobody asked for').toEqual([]);
}

for (const kit of KITS) {
    test(`[${kit}] ${COUNTED} is the kit's, or ours for a reason`, async ({ page }) => {
        test.slow();
        await open(page, kit);
        await counted(page);
    });
}

// ─── What a person does there ────────────────────────────────────────────────

interface Control {
    name: string | RegExp;
    /** What one press asks of the app: once, whatever the key. */
    act?: string | RegExp;
    /** Or what the control is called after it: pressed twice, it would have its first name back. */
    turns?: string;
    /** Its word, for a change of language. */
    word: string;
}
interface Place {
    put: string;
    /** What holds it. */
    within: string;
    controls: Control[];
    /** Drawn, and not to be pressed yet. */
    off?: string[];
}
const COPY: Control = { name: /^Copy$|^Copied!$/, act: /^copy: /, word: 'copy' };
const DOWNLOAD: Control = { name: 'Download', act: /^download: /, word: 'download' };

/** By the page they are played on, one after the other. */
const PLACES: Record<string, Record<string, Place>> = {
    'a document, whole or on one line, and a file': {
        'a document': { put: 'document', within: '.aparte-segment-artifact-card', controls: [COPY, DOWNLOAD, { name: 'Open', act: 'open', word: 'openArtifact' }] },
        'a document on one line': { put: 'document on a line', within: '.aparte-segment-artifact-card', controls: [{ name: /^Open: Page$/, act: 'open', word: 'openArtifact' }] },
        'a file': { put: 'file', within: '.aparte-segment-artifact-file', controls: [DOWNLOAD] },
    },
    'what a command wrote, a reply cut short, the summary of what came before': {
        'what a command wrote': { put: 'command', within: '.aparte-segment-tool-call', controls: [{ ...COPY, act: 'copy: 12 passed' }] },
        'a reply cut short': { put: 'reply cut short', within: '.aparte-finish-note', controls: [{ name: 'Continue', act: 'continue', word: 'continueReply' }] },
        'the summary': { put: 'checkpoint', within: '.aparte-checkpoint', controls: [{ name: /^(Show|Hide) summary$/, turns: 'Hide summary', word: 'checkpointShow' }] },
    },
    'the panel of a document and the view of a sub-agent': {
        'the panel': {
            put: 'panel', within: 'aparte-artifact-panel', off: ['Next version'],
            controls: [{ name: 'Previous version', act: 'version 2', word: 'previousVersion' }, { name: 'Close', act: 'close', word: 'closeArtifact' }],
        },
        'the view': { put: 'agent', within: 'aparte-subagent-view', controls: [{ name: 'Close', act: 'close', word: 'subagentsClose' }] },
    },
};

const control = (page: Page, { within }: Place, { name }: Pick<Control, 'name'>): Locator => page.locator(within).first().getByRole('button', { name, exact: true });

/** The place as it is at first, with nothing asked of the app yet. */
async function fresh(page: Page, place: Place): Promise<void> {
    await clear(page);
    await put(page, place.put);
    if (place.put === 'file') {
        await expect(page.locator(place.within)).toBeVisible();
        await expect(control(page, place, DOWNLOAD), 'nothing to download yet').toHaveCount(0);
        await page.evaluate(() => { window.places.make(); });
    }
    for (const one of place.controls) await expect(control(page, place, one)).toBeVisible();
    // The panel says which version it opens on.
    await expect.poll(async () => { const now = (await acts(page)).length; await page.evaluate(() => new Promise(requestAnimationFrame)); return (await acts(page)).length === now; }).toBe(true);
    await page.evaluate(() => { window.places.acts.length = 0; });
}

/** From what comes before the place, by Tab; along a row, which is one stop, by the arrows. */
async function reach(page: Page, at: Locator, name: string | RegExp): Promise<void> {
    if (await page.locator('[data-app="before"]').count()) await page.locator('[data-app="before"]').focus(); else await thread(page).focus();
    const along = (): Promise<boolean> => at.evaluate((el) => !!document.activeElement?.closest('[role="toolbar"], [role="tablist"]')?.contains(el));
    for (let i = 0; i < 25 && !(await holdsTheFocus(at)); i++) {
        await pressToMove(page, 'Tab');
        for (let j = 0; j < 4 && !(await holdsTheFocus(at)) && await along(); j++) await pressToMove(page, 'ArrowRight');
    }
    expect(await holdsTheFocus(at), `the keyboard reaches ${String(name)}`).toBe(true);
}

/** Another language, another kit, then the first again, under the finger of whoever is there. `renamed`: the control, once its word is Zebra. */
async function keepsTheFocus(page: Page, word: string, renamed: Locator): Promise<void> {
    await page.evaluate((key) => { window.realchat.config.extendLocale({ [key]: 'Zebra' }); }, word);
    await expect(renamed, 'the language changed').toBeVisible();
    expect(await holdsTheFocus(renamed), 'the language changed: the focus stays').toBe(true);
    for (const plain of [true, false]) {
        const when = plain ? 'another kit' : 'the first kit again';
        await page.evaluate((away) => {
            const { config } = window.realchat;
            if (away) window.kitAway = config.getKit() ?? null;
            config.setKit(away ? null : window.kitAway!);
        }, plain);
        await expect(renamed, when).toBeVisible();
        await expect.poll(() => holdsTheFocus(renamed), `${when}: the focus stays`).toBe(true);
    }
}
/** The roles the page holds: as many as before, once a place has gone. */
const roles = (page: Page): Promise<{ live: number; stray: number }> => page.evaluate(() => {
    const { live, stray } = window.realchat.mountedRoles();
    return { live, stray: stray.length };
});
const clear = (page: Page): Promise<void> => page.evaluate(() => window.places.clear());
/** What the page is like with no place on it. */
async function empty(page: Page): Promise<{ live: number; stray: number }> {
    await clear(page);
    await expect.poll(async () => (await roles(page)).stray).toBe(0);
    return roles(page);
}

/** What a place owes anybody, whoever draws it. */
async function judge(page: Page, place: Place): Promise<void> {
    const before = await empty(page);

    for (const one of place.controls) {
        for (const how of ['Enter', 'Space', 'click'] as const) {
            await fresh(page, place);
            const at = control(page, place, one);
            if (how === 'click') await at.click();
            else {
                await reach(page, at, one.name);
                await page.keyboard.press(how);
            }
            const what = `${String(one.name)}, ${how}`;
            if (one.act) {
                await expect.poll(() => acts(page), what).toHaveLength(1);
                expect((await acts(page))[0], what).toEqual(typeof one.act === 'string' ? one.act : expect.stringMatching(one.act));
            } else await expect(at, what).toHaveAccessibleName(one.turns!);
            if (how !== 'click') await expect.poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement !== document.documentElement), `${what}: the focus is somewhere`).toBe(true);
            if (one.act) expect(await acts(page), `${what}: once`).toHaveLength(1);
        }
    }

    await fresh(page, place);
    for (const name of place.off ?? []) {
        const at = control(page, place, { name });
        await expect(at, `${name} is off`).toBeDisabled();
        await at.click({ force: true });
        expect(await acts(page), `${name} is off: a press asks nothing`).toEqual([]);
    }

    const one = place.controls[0]!;
    await reach(page, control(page, place, one), one.name);
    await keepsTheFocus(page, one.word, control(page, place, { name: /^Zebra/ }));

    expect(await violations(page, place.within), 'no serious axe violation').toEqual([]);
    await clear(page);
    await expect.poll(() => roles(page), 'taken away, it leaves nothing').toEqual(before);
}

const card = (page: Page): Locator => page.locator('.aparte-segment-artifact-card').first();
const inPlace = (page: Page): Promise<boolean> => page.evaluate(() => !!document.activeElement && document.activeElement !== document.body && document.activeElement !== document.documentElement);

/** The places with gestures of their own. */
const GESTURES: Record<string, (page: Page) => Promise<void>> = {
    'the views beside the chat: a tab each, as many as wanted, down to none and back': async (page) => {
        const before = await empty(page);
        await put(page, 'views');
        const views = page.locator('aparte-views');
        const row = views.getByRole('toolbar', { name: 'Beside the chat' });
        const tab = (name: string): Locator => row.getByRole('button', { name, exact: true });
        const on = (name: string): Promise<void> => expect(tab(name)).toHaveAttribute('aria-pressed', 'true');
        const plus = views.getByRole('button', { name: 'Open a view', exact: true });
        // Vuetify opens nothing in the 50 ms after a menu closed. Counted in the page, after its own count began.
        const handsPace = (): Promise<void> => page.evaluate(() => new Promise<void>((done) => { setTimeout(done, 100); }));
        const pick = async (name: RegExp): Promise<void> => {
            await handsPace();
            await plus.focus();
            await page.keyboard.press('Enter');
            // A library gives the focus to its first entry a moment after the menu is drawn. Sooner than that,
            // the key meant for this entry goes to that one: no hand is that quick, a busy machine's robot is.
            await expect(page.locator('[role^="menuitem"]:focus')).toHaveCount(1);
            await page.getByRole('menuitem', { name }).press('Enter');
            await expect(page.getByRole('menu')).toHaveCount(0);
        };
        // Nothing open: the kinds, each with its shortcut, which is not in its name.
        await expect(views.getByRole('button', { name: 'Changes +4 −1', exact: true })).toHaveAttribute('aria-keyshortcuts', 'Ctrl+Shift+Y');
        await views.getByRole('button', { name: 'Notes', exact: true }).click();
        await on('Notes');
        await pick(/^Notes/);
        await on('Notes 2');
        await expect(views.getByText('The notes').filter({ visible: true })).toHaveCount(1);
        await pick(/^Changes/);
        await pick(/^Notes/);
        await pick(/^Changes/);
        await on('Changes');
        await expect(views.locator('.aparte-views__tab')).toHaveCount(4);

        // The list says the shortcut at the far edge, on the line of the name, and the page hears it.
        await handsPace();
        await plus.click();
        const entry = page.getByRole('menuitem', { name: /^Notes/ });
        await expect(entry).toHaveAttribute('aria-keyshortcuts', 'Ctrl+Shift+U');
        const line = await entry.evaluate((el) => {
            const said = [...el.querySelectorAll('*')].reverse().find((one) => one.textContent === 'Ctrl+Shift+U')!;
            const [box, keys] = [el.getBoundingClientRect(), said.getBoundingClientRect()];
            return { shown: keys.width > 0, end: box.right - keys.right, tall: Math.round(keys.height), middle: Math.abs((box.top + box.bottom) / 2 - (keys.top + keys.bottom) / 2) };
        });
        expect.soft(line.shown, 'the shortcut is shown').toBe(true);
        expect.soft(line.end, 'at the far edge').toBeLessThan(40);
        expect.soft(line.middle, 'on the line of the name').toBeLessThan(6);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await page.keyboard.press('Control+Shift+U');
        await on('Notes 3');

        // More than the row can hold: it scrolls, on one line, the one shown in sight and the + after it.
        for (let i = 0; i < 4; i++) await pick(/^Notes/);
        await on('Notes 7');
        await waitForStill(page, { selector: '.aparte-views__bar' });
        const fits = await views.evaluate((el) => {
            const row = el.querySelector('.aparte-views__tabs')!;
            const box = (at: Element): DOMRect => at.getBoundingClientRect();
            const [bar, shown, add] = [box(row), box(el.querySelector('.aparte-views__tab[data-shown]')!), box(el.querySelector('.aparte-views__add')!)];
            const tabs = [...el.querySelectorAll('.aparte-views__tab')].map(box);
            return {
                scrolls: row.scrollWidth > row.clientWidth, oneLine: row.scrollHeight <= row.clientHeight + 1 && new Set(tabs.map((tab) => Math.round(tab.top))).size === 1,
                inSight: shown.left >= bar.left - 1 && shown.right <= bar.right + 1, plus: add.left >= bar.right - 1 && add.right <= box(el).right + 1,
                stops: [...row.querySelectorAll<HTMLElement>('button, [role="button"], a[href]')].filter((one) => one.tabIndex === 0).length,
                crossInside: tabs.every((tab, i) => { const cross = box(el.querySelectorAll('.aparte-views__cross')[i]!); return cross.right <= tab.right + 1 && cross.left >= tab.left; }),
            };
        });
        expect.soft(fits).toEqual({ scrolls: true, oneLine: true, inSight: true, plus: true, stops: 1, crossInside: true });
        expect.soft(await violations(page, 'aparte-views')).toEqual([]);

        // By the keys: along the row, and closed from it, the focus beside what went.
        await tab('Notes 7').focus();
        await page.keyboard.press('Home');
        await expect(tab('Notes')).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(tab('Notes 2')).toBeFocused();
        await on('Notes 7');
        await page.keyboard.press('Delete');
        await expect(tab('Notes 2')).toHaveCount(0);
        await expect(tab('Changes')).toBeFocused();
        await row.getByRole('button', { name: 'Close Notes 7', exact: true }).click();
        await on('Notes 6');
        expect(await acts(page)).toEqual([]);

        // A page and a terminal, in the same boxes.
        await pick(/^Browser/);
        await views.getByRole('button', { name: 'Run it' }).click();
        await expect(page.frameLocator('aparte-browser iframe').getByRole('heading', { name: 'It runs' })).toBeVisible();
        await expect(views.getByRole('textbox', { name: 'Address of the page' })).toHaveValue('http://localhost:5173/');
        await expect(views.getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
        expect.soft(await violations(page, '.aparte-browser__bar')).toEqual([]);
        await pick(/^Terminal/);
        await expect(views.getByRole('textbox', { name: 'Command' })).toBeFocused();
        await page.keyboard.type('false');
        await page.keyboard.press('Enter');
        await expect(views.locator('aparte-shell')).toContainText('exit 1');

        // The last one closes, and the pane with it.
        const crosses = views.locator('.aparte-views__cross').getByRole('button');
        while (await crosses.count()) await crosses.first().click();
        await expect(views).toBeHidden();
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'a document being written: Copy answers, the rest waits for its end': async (page) => {
        await put(page, 'document being written');
        const button = (name: string | RegExp): Locator => card(page).getByRole('button', { name, exact: true });
        await expect(card(page)).toContainText('half');
        await reach(page, button(COPY.name), 'Copy');
        await page.keyboard.press('Enter');
        await expect.poll(() => acts(page)).toEqual([expect.stringMatching(/^copy: .*half/)]);
        // Its word goes back a second and a half later, and a kit may draw the whole row again for it: not under a press.
        await expect(button('Copy')).toBeVisible();
        for (const off of [button('Download'), button('Open'), card(page).getByRole('tab', { name: 'Preview' })]) {
            await expect(off).toBeDisabled();
            await off.click({ force: true });
        }
        expect(await acts(page), 'off, a press asks nothing').toHaveLength(1);
        await expect(page.locator('iframe'), 'and nothing of it runs').toHaveCount(0);
        await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
        await expect(button('Download')).toBeEnabled();
        await expect(button('Open')).toBeEnabled();
        await expect(card(page).getByRole('tab', { name: 'Preview' })).toBeEnabled();
    },
    'the tabs of a document: Preview runs when it is chosen, once, and stays through a change': async (page) => {
        const before = await empty(page);
        await put(page, 'document');
        const tab = (name: string): Locator => card(page).getByRole('tab', { name });
        const frame = page.locator('iframe');
        await expect(tab('Code')).toHaveAttribute('aria-selected', 'true');
        await expect(frame).toHaveCount(0);
        await reach(page, tab('Preview'), 'Preview');
        // Some libraries choose as the focus comes, others wait for Enter.
        if (await tab('Preview').getAttribute('aria-selected') !== 'true') await page.keyboard.press('Enter');
        await expect(tab('Preview')).toHaveAttribute('aria-selected', 'true');
        await expect(frame).toHaveCount(1);
        await expect(card(page).getByRole('tabpanel')).toHaveAccessibleName('Preview');
        await frame.evaluate((el) => { el.dataset['first'] = ''; });
        await page.evaluate(() => { window.realchat.config.extendLocale({ preview: 'Zebra' }); });
        await expect(tab('Zebra')).toBeFocused();
        expect(await frame.evaluate((el) => 'first' in el.dataset), 'the same frame: nothing ran twice').toBe(true);
        await tab('Code').click();
        await expect(card(page).getByText('<p>hi</p>')).toBeVisible();
        expect(await violations(page, '.aparte-segment-artifact-card')).toEqual([]);
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'a comment on a diff: written on two lines, sent once, and the line has the keyboard back': async (page) => {
        const before = await empty(page);
        await put(page, 'diff');
        const diff = page.locator('aparte-diff');
        const line = diff.getByRole('button', { name: 'Line 27' });
        const field = diff.getByRole('textbox', { name: 'Comment on line 27' });
        const button = (name: string): Locator => diff.getByRole('button', { name, exact: true });
        await line.focus();
        await page.keyboard.press('Enter');
        await expect(field).toBeFocused();
        await expect(button('Comment'), 'nothing to send').toBeDisabled();
        await page.keyboard.type('Why');
        await page.keyboard.press('Enter');
        await page.keyboard.type('this?');
        await expect(field).toHaveValue('Why\nthis?');
        await expect(button('Comment')).toBeEnabled();
        // The kit goes and comes back under what is being written.
        for (const plain of [true, false]) {
            await page.evaluate((away) => {
                const { config } = window.realchat;
                if (away) window.kitAway = config.getKit() ?? null;
                config.setKit(away ? null : window.kitAway!);
            }, plain);
            await expect(field).toHaveValue('Why\nthis?');
            await expect(field).toBeFocused();
        }
        expect(await violations(page, '.aparte-diff-form')).toEqual([]);
        await reach(page, button('Cancel'), 'Cancel');
        await page.keyboard.press('Space');
        await expect(field).toHaveCount(0);
        await expect(line, 'closed: the line it was on').toBeFocused();
        await page.keyboard.press('Enter');
        await expect(field, 'the words were kept').toHaveValue('Why\nthis?');
        await page.keyboard.press('ControlOrMeta+Enter');
        await expect(field).toHaveCount(0);
        expect(await acts(page)).toEqual(['comment: Why\nthis?']);
        await expect(line).toBeFocused();
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'the launcher: opened, enlarged and closed from the keyboard, which goes in and comes back': async (page) => {
        const before = await empty(page);
        await put(page, 'launcher');
        const launcher = page.locator('aparte-launcher');
        const button = (name: string): Locator => launcher.getByRole('button', { name, exact: true });
        await reach(page, button('Open the chat'), 'Open the chat');
        await page.keyboard.press('Enter');
        await expect(button('Expand the chat')).toBeVisible();
        await expect.poll(() => inPlace(page)).toBe(true);
        await button('Expand the chat').focus();
        await page.keyboard.press('Space');
        await expect(button('Shrink the chat')).toBeFocused();
        await keepsTheFocus(page, 'launcherRestore', button('Zebra'));
        expect(await violations(page, 'aparte-launcher')).toEqual([]);
        await launcher.locator('[data-aparte-launcher-close]').getByRole('button').focus();
        await page.keyboard.press('Enter');
        await expect(button('Open the chat')).toBeFocused();
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'the list of "/": a row is reached, a list in it opens, and the words stay in the message': async (page) => {
        await clear(page);
        await put(page, 'slash');
        await composer(page).click();
        await page.keyboard.type('/');
        const row = (name: RegExp): Locator => page.locator('aparte-triggers').getByRole('option', { name });
        await expect(row(/^One/)).toBeVisible();
        const on = (): Promise<string> => page.evaluate(() => {
            const field = document.activeElement!;
            return document.getElementById(field.getAttribute('aria-activedescendant') ?? '')?.textContent?.trim() ?? '';
        });
        await expect.poll(on, 'the first is on').toMatch(/^One/);
        await page.keyboard.press('ArrowDown');
        await expect.poll(on).toMatch(/^Two/);
        // The one the keyboard is on does not look like the others.
        const look = (at: Locator): Promise<string> => at.evaluate((el) => { const css = getComputedStyle(el); return `${css.backgroundColor} ${css.backgroundImage} ${css.outlineStyle} ${css.boxShadow} ${css.color}`; });
        await expect.poll(async () => await look(row(/^Two/)) !== await look(row(/^One/)), 'the one it is on shows').toBe(true);
        expect(await violations(page, 'aparte-triggers')).toEqual([]);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowRight');
        await expect(row(/^Three/)).toBeVisible();
        expect(await focusIsIn(page, 'aparte-composer-input'), 'the focus never left').toBe(true);
        await page.keyboard.press('Enter');
        await expect(composer(page)).toContainText('Three');
        await clear(page);
    },
    'how much is asked before acting: one is picked, and the app told once': async (page) => {
        const before = await empty(page);
        await put(page, 'modes');
        const modes = page.locator('aparte-approval-mode [data-aparte-part="trigger"]').first();
        // What takes the focus: `data-aparte-part` may be on a box around it.
        const control = modes.locator('xpath=descendant-or-self::*[self::select or @role="combobox" or @aria-haspopup="listbox"]').first();
        await expect(control).toHaveAccessibleName(/Approval mode/);
        await control.focus();
        if (await control.evaluate((el) => el.tagName === 'SELECT')) await control.selectOption({ label: 'Plan' });
        else {
            await page.keyboard.press('Enter');
            await page.getByRole('option', { name: 'Plan', exact: true }).click();
            await expect(modes).toContainText('Plan');
        }
        await expect.poll(() => acts(page)).toEqual(['mode: plan']);
        await expect.poll(() => inPlace(page)).toBe(true);
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'why a reply is bad: said once, and the keyboard stays in the message': async (page) => {
        const before = await empty(page);
        const last = page.locator('aparte-chat-bubble[message-id="a1"]');
        for (const [name, told] of [['Too long', ['reason: Too long']], ['Not now', []]] as const) {
            await clear(page);
            await put(page, 'command');
            await last.hover();
            await last.getByRole('button', { name: 'Bad reply' }).focus();
            await page.keyboard.press('Enter');
            const why = last.getByRole('group', { name: 'What went wrong?' });
            await reach(page, why.getByRole('button', { name }), name);
            await page.evaluate(() => { window.places.acts.length = 0; });
            await page.keyboard.press('Enter');
            await expect(why).toHaveCount(0);
            expect(await acts(page)).toEqual(told);
            await expect.poll(() => focusIsIn(page, 'aparte-chat-bubble')).toBe(true);
        }
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'the messages summarised are sent again only once it is confirmed': async (page) => {
        const before = await empty(page);
        await put(page, 'checkpoint');
        const line = page.locator('.aparte-checkpoint');
        const button = (name: string): Locator => line.getByRole('button', { name, exact: true });
        await reach(page, button('Restore'), 'Restore');
        await page.keyboard.press('Enter');
        const question = line.getByRole('group', { name: 'Send the original messages to the model again?' });
        await expect(question.getByRole('button', { name: 'Restore' })).toBeFocused();
        await reach(page, button('Cancel'), 'Cancel');
        await page.keyboard.press('Enter');
        await expect(question).toHaveCount(0);
        await expect.poll(() => holdsTheFocus(line)).toBe(true);
        await button('Restore').click();
        await question.getByRole('button', { name: 'Restore' }).focus();
        await page.keyboard.press('Space');
        await expect(line).toHaveCount(0);
        await expect.poll(() => focusIsIn(page, 'aparte-chat-bubble'), 'the message it sat on').toBe(true);
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);
    },
    'what floats over the thread and what waits under it: kept through a change, gone without a trace': async (page) => {
        const before = await empty(page);
        await put(page, 'long thread');
        await thread(page).hover();
        const down = page.getByRole('button', { name: 'Scroll to bottom' });
        await expect.poll(async () => { await page.mouse.wheel(0, -600); return down.count(); }).toBe(1);
        await down.focus();
        await keepsTheFocus(page, 'scrollToBottom', page.getByRole('button', { name: 'Zebra' }));
        await clear(page);
        await expect.poll(() => roles(page)).toEqual(before);

        await put(page, 'messages that wait');
        await expect(card(page)).toContainText('half');
        for (const text of ['first', 'second']) {
            await composer(page).click();
            await page.keyboard.type(text);
            await page.keyboard.press('Enter');
        }
        const row = page.getByRole('toolbar', { name: 'second', exact: true });
        const remove = row.getByRole('button', { name: 'Remove' });
        await remove.focus();
        await keepsTheFocus(page, 'queueRemove', row.getByRole('button', { name: 'Zebra' }));
        expect(await violations(page, 'aparte-composer')).toEqual([]);
    },
};

for (const kit of KITS) {
    for (const [title, group] of Object.entries(PLACES)) {
        test(`[${kit}] ${title}: named, reached, pressed once, kept through a change, gone without a trace`, async ({ page }) => {
            test.slow();
            await open(page, kit);
            for (const [name, place] of Object.entries(group)) await test.step(name, () => judge(page, place));
        });
    }
    for (const [title, play] of Object.entries(GESTURES)) {
        test(`[${kit}] ${title}`, async ({ page }) => {
            test.slow();
            await open(page, kit);
            await play(page);
        });
    }
}

// Some libraries hear Escape before anything inside their dialog does. What a kit draws is played there by `kit-gestures`.
test('[app] in the app’s own dialog, Escape closes the list of "/", a picture in full or Quote, and nothing else', async ({ page }) => {
    await open(page, 'app', '&dialog');
    const app = (): Promise<string | undefined> => page.evaluate(() => document.documentElement.dataset['appDialog']);
    const closesOnly = async (what: Locator): Promise<void> => {
        await expect(what).toBeVisible();
        await page.keyboard.press('Escape');
        await expect.soft(what).toBeHidden();
        await page.waitForTimeout(350); // the app's dialog must not follow
        expect.soft(await app(), 'the dialog is still there').toBe('true');
    };
    expect(await app()).toBe('true');
    await put(page, 'slash');
    await composer(page).click();
    await page.keyboard.type('A draft /');
    await closesOnly(page.locator('aparte-triggers [role="listbox"]'));
    await expect.soft(composer(page), 'and the draft').toHaveText('A draft /');

    await put(page, 'pictures');
    const tile = page.getByRole('button', { name: /Picture 1/ }).first();
    await tile.focus();
    await page.keyboard.press('Enter');
    await closesOnly(page.getByRole('dialog', { name: /Picture 1/ }));
    await expect.soft(tile).toBeFocused();

    await page.evaluate(() => { window.realchat.core.setupQuoteSelection(); });
    await page.getByText('The sky is blue.').dblclick({ position: { x: 12, y: 10 } });
    await closesOnly(page.locator('.aparte-quote-btn'));
});

for (const kit of ['native', 'aparte'] as const) {
    test(`[${kit}] in forced colours, the tab on show, a gauge near its end, the marks of the rail and a picture with the focus are seen`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'forced colours are emulated in Chromium only');
        await page.emulateMedia({ forcedColors: 'active' });
        await open(page, kit);
        await put(page, 'everything');
        // A ground of nothing shows the page's, which is the colour it is given with no strength.
        const ground = (at: Locator): Promise<string> => at.first().evaluate((el) => getComputedStyle(el).backgroundColor.replace(/^rgba\((.*), 0\)$/, 'rgb($1)'));
        const sheet = await ground(page.locator('body'));
        const tab = (name: string): Promise<string> => page.locator('aparte-artifact-panel').getByRole('tab', { name }).evaluate((el) => {
            const { backgroundColor, textDecorationLine } = getComputedStyle(el);
            // A veil of 8 % is not seen either.
            return `${/, 0(\.0\d*)?\)$/.test(backgroundColor) ? 'no ground' : backgroundColor}, ${textDecorationLine}`;
        });
        expect.soft(await tab('Code'), 'the tab on show').not.toBe(await tab('Preview'));
        expect.soft(await ground(page.locator('aparte-context .aparte-progress__bar')), 'what is used').not.toBe(await ground(page.locator('aparte-context .aparte-progress')));
        expect.soft(await ground(page.locator('.aparte-scroll-rail__tick')), 'a mark of the rail').not.toBe(sheet);
        const tile = page.locator('.aparte-media__tile').first();
        await tile.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        expect.soft(await tile.evaluate((el) => { const css = getComputedStyle(el); return css.outlineStyle !== 'none' && !/, 0\)$/.test(css.outlineColor); }), 'the ring of a picture').toBe(true);
    });
}

test('[aparte] on a phone, the mode is read whole, and what "/" opens keeps its margins', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 700 });
    await open(page, 'aparte');
    await page.evaluate(() => { const { column } = window.realchat; column.parentElement!.style.gridTemplateColumns = '1fr'; column.style.display = 'none'; });
    await put(page, 'modes');
    await put(page, 'slash');
    const word = page.locator('aparte-approval-mode .aparte-select-label-text');
    await expect(word).toHaveText('Ask');
    expect.soft(await word.evaluate((el) => el.scrollWidth - el.clientWidth), 'the mode is not cut').toBeLessThanOrEqual(0);
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), 'nothing sticks out').toBeLessThanOrEqual(360);
    await composer(page).click();
    await page.keyboard.type('/');
    const box = (await page.locator('aparte-triggers [role="listbox"]').boundingBox())!;
    expect.soft(box.x, 'its start').toBeGreaterThanOrEqual(8);
    expect.soft(box.x + box.width, 'its end').toBeLessThanOrEqual(352);
});

// ─── The proof that all this can fail ────────────────────────────────────────

/** Draws every button of the page with a mistake. The kit is one of components (`?kit=vanilla`), so what it is told can be bent. */
const bent = (page: Page, how: 'twice' | 'nameless' | 'never off' | 'deaf to a change' | 'out of reach'): Promise<void> => page.evaluate((mistake) => {
    type Told = { label: string; disabled: boolean; onAct(): void };
    type Mount = (box: HTMLElement, props: Told, slot: unknown) => { update(props: Told): void; destroy(): void };
    const { config, defineKit } = window.realchat;
    const kit = config.getKit()!;
    const button = kit.roles.button as unknown as Mount;
    const bend = (props: Told): Told => ({
        ...props,
        ...(mistake === 'twice' ? { onAct() { props.onAct(); props.onAct(); } } : {}),
        ...(mistake === 'nameless' ? { label: '' } : {}),
        ...(mistake === 'never off' ? { disabled: false } : {}),
    });
    const drawn: Mount = (box, props, slot) => {
        // The kit may draw a turn later, and write the attribute again.
        if (mistake === 'out of reach') {
            const hide = (): void => { for (const el of box.querySelectorAll<HTMLElement>('button')) if (el.tabIndex !== -1) el.tabIndex = -1; };
            new MutationObserver(hide).observe(box, { childList: true, subtree: true, attributes: true });
        }
        const view = button(box, bend(props), slot);
        return { ...view, update(next) { if (mistake !== 'deaf to a change') view.update(bend(next)); } };
    };
    config.setKit(defineKit({ ...kit, name: 'bent', roles: { ...kit.roles, button: drawn as never } }));
}, how);
/** Faults of whoever draws the count reads, and what it says of each. */
const COUNTED_FAULTS: Record<string, { put(): void; said: 'strangers' | 'undressed'; as: RegExp }> = {
    'a button written by hand': {
        put: () => { window.realchat.chat.querySelector('aparte-composer')!.append(Object.assign(document.createElement('button'), { textContent: 'By hand' })); },
        said: 'strangers', as: /"By hand"/,
    },
    'a class of our kit written by hand': {
        // On a button of the list, which the count would let through otherwise.
        put: () => { document.querySelector('.aparte-conv-item__select')!.classList.add('aparte-btn'); },
        said: 'undressed', as: /^aparte-btn on .*aparte-conv-item__select/,
    },
};
for (const [fault, { put: commit, said, as }] of Object.entries(COUNTED_FAULTS)) {
    test(`[fault] ${fault} is counted`, async ({ page }) => {
        await open(page, 'vanilla');
        await put(page, 'everything');
        expect(await page.evaluate(() => window.places.count()).then(({ strangers, undressed }) => [...strangers, ...undressed]), 'nothing before it').toEqual([]);
        await page.evaluate(commit);
        expect((await page.evaluate(() => window.places.count()))[said]).toEqual([expect.stringMatching(as)]);
    });
}
/** Faults of a kit, or of who asks for a role: the place, and the words of the check that sees it. */
const FAULTS: Record<string, { place: string; seen: RegExp; put(page: Page): Promise<void> }> = {
    'a role that is never given back': {
        place: 'the panel', seen: /it leaves nothing/,
        put: (page) => page.evaluate(() => {
            const { places, realchat } = window;
            const { put } = places;
            places.put = async (name) => { await put(name); realchat.core.mountButton(realchat.chat.appendChild(document.createElement('div')), { label: 'Left behind', onAct() {} }, { owner: document.body }); };
        }),
    },
    'an act called twice': { place: 'the view', seen: /Close, Enter/, put: (page) => bent(page, 'twice') },
    'a button with no name': { place: 'the view', seen: /name: 'Close'/, put: (page) => bent(page, 'nameless') },
    'a button that is never off': { place: 'the panel', seen: /Next version is off/, put: (page) => bent(page, 'never off') },
    'a button that keeps its first words': { place: 'the view', seen: /the language changed/, put: (page) => bent(page, 'deaf to a change') },
    'a button the keyboard passes over': { place: 'the view', seen: /the keyboard reaches Close/, put: (page) => bent(page, 'out of reach') },
};
for (const [fault, { place, seen, put: commit }] of Object.entries(FAULTS)) {
    test(`[fault] ${fault} is seen in "${place}"`, async ({ page }) => {
        test.slow();
        await open(page, 'vanilla');
        await commit(page);
        const judged = Object.values(PLACES).flatMap((group) => Object.entries(group)).find(([name]) => name === place)![1];
        await expect(judge(page, judged)).rejects.toThrow(seen);
    });
}
