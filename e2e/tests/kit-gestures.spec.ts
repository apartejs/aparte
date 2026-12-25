import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { AparteConversationListItem } from '@aparte/core';
import { gatedViolations } from '../helpers/axe.js';
import { limits } from '../kit/limits';
import type {} from '../kit/realchat';

/**
 * What core must do in a real chat, whatever draws it: the gestures a person makes every day,
 * and what tries to break them. The conformance suite judges a kit; this one judges the chat
 * that wears it (`e2e/kit/realchat.ts`). A title starts with the kit it runs on, as there:
 * `[native]`, `[aparte]`, `[vanilla]`, `[mixed]` on `/?kit=<name>`, `[app]` on `/`.
 */

const KITS = ['native', 'aparte', 'vanilla', 'mixed', 'app'] as const;
type Kit = (typeof KITS)[number];
/** The kits whose look is ours to keep: the others are the app's business. */
const OUR_LOOKS: readonly Kit[] = ['native', 'aparte'];

declare global {
    // What a test leaves in the page between two steps.
    interface Window {
        /** The element that holds the whole chat app: the list and the chat. */
        appRoot?: HTMLElement;
        retriedWith?: string;
        deleted?: number;
        outside?: string[];
        freeEscapes?: number;
        appClosed?: number;
        shifts?: string[];
        scrolled?: number[];
        template?: string;
        kitBefore?: ReturnType<Window['realchat']['config']['getKit']>;
        home?: HTMLElement;
    }
}

const test = base.extend<{ nothingComplains: void }>({
    nothingComplains: [async ({ page }, use) => {
        const heard: string[] = [];
        page.on('pageerror', (e) => heard.push(e.message));
        page.on('console', (m) => {
            if (m.type() === 'error' || m.type() === 'warning') heard.push(`${m.type()}: ${m.text()}`);
        });
        await use();
        // The page has no store of conversations, which the chat of a wrapper says when a row is chosen.
        // `[JavaScript Warning:` is Firefox's own note on the code of a library, not a word of the page.
        expect(heard.filter((t) => !/ResizeObserver loop|favicon|\[ConversationController\] unknown id or no manager|\[JavaScript Warning:/.test(t)), 'no page error, no console warning').toEqual([]);
    }, { auto: true }],
});

test.use({ viewport: { width: 1100, height: 800 } });

async function open(page: Page, kit: Kit, { query = '', messages = 20 }: { query?: string; messages?: number } = {}): Promise<void> {
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(30_000);
    const params = [kit === 'app' ? '' : `kit=${kit}`, query].filter(Boolean).join('&');
    await page.goto(params ? `/?${params}` : '/');
    await page.waitForFunction(() => document.documentElement.dataset['realchat'] === 'ready');
    await page.evaluate(async (n) => {
        const { chat, list } = window.realchat;
        let root: HTMLElement = chat;
        while (!root.contains(list) && root.parentElement) root = root.parentElement;
        window.appRoot = root;
        if (n) await window.realchat.load(n);
    }, messages);
}

// ─── What a person sees ──────────────────────────────────────────────────────

/** `Conversation 4` is the row `c3`; the id stays when the title changes. */
const row = (page: Page, id: string): Locator => page.locator(`[data-conv-id="${id}"]`);
const rowTrigger = (page: Page, id: string): Locator => row(page, id).locator('[data-aparte-part="trigger"]').first();
const item = (page: Page, name: string | RegExp): Locator => page.getByRole('menuitem', { name }).first();
const question = (page: Page): Locator => page.getByRole('alertdialog');
const composer = (page: Page): Locator => page.getByRole('textbox', { name: 'Type a message...' });
const send = (page: Page): Locator => page.getByRole('button', { name: 'Send', exact: true }).first();
const stop = (page: Page): Locator => page.getByRole('button', { name: 'Stop', exact: true }).first();
/** The same, for a page a library hides from the accessibility tree while its menu is open. */
const writing = (page: Page): Locator => page.locator('aparte-composer-send[data-act="stop"]');
const lastReply = (page: Page): Locator => page.getByRole('article', { name: 'Assistant response' }).last();
const regenerate = (page: Page): Locator => lastReply(page).locator('[data-aparte-part="custom:regenerate-with"]').first();
const picker = (page: Page): Locator => page.locator('aparte-model-selector [data-aparte-part="trigger"]').first();

async function openMenu(page: Page, id: string): Promise<void> {
    await row(page, id).hover();
    await rowTrigger(page, id).click();
    await expect(page.getByRole('menu').first()).toBeVisible();
}

/** Escape closes the sub-menu first with some libraries, everything with others. */
async function closeMenus(page: Page): Promise<void> {
    for (let i = 0; i < 2 && await page.getByRole('menu').count(); i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
    }
    await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Opens the "Delete?" question of a row, and waits for it to hold the focus. */
async function ask(page: Page, id: string): Promise<void> {
    await openMenu(page, id);
    await item(page, /^Delete/).click();
    await expect(question(page)).toBeVisible();
    await page.waitForFunction(() => !!document.activeElement?.closest('[role=alertdialog]'));
}

async function sendMessage(page: Page, text: string): Promise<void> {
    await composer(page).click();
    await page.keyboard.type(text);
    await send(page).click();
    await expect(stop(page)).toBeVisible();
}

/** What has the focus, by what one would read there. Some libraries keep it on the box and name the entry it is on. */
const focused = (page: Page): Promise<string> => page.evaluate(() => {
    // Firefox warns about an empty id.
    const at = document.activeElement?.getAttribute('aria-activedescendant');
    const on = at ? document.getElementById(at) : null;
    const a = (on ?? document.activeElement) as (HTMLElement & { value?: string }) | null;
    if (!a || a === document.body || a === document.documentElement) return 'BODY';
    return (a.getAttribute('aria-label') || a.textContent?.trim() || a.value || a.tagName).slice(0, 40);
});
const focusIsIn = (page: Page, selector: string): Promise<boolean> =>
    page.evaluate((s) => !!document.activeElement?.closest(s), selector);

/** What keeps the page from being used: nothing, once everything that was open is closed. */
const blocked = (page: Page): Promise<string> => page.evaluate(() => {
    const out: string[] = [];
    const body = getComputedStyle(document.body);
    if (body.pointerEvents === 'none') out.push('no pointer on the body');
    if (body.overflow === 'hidden' || getComputedStyle(document.documentElement).overflow === 'hidden') out.push('scrolling locked');
    for (let a: HTMLElement | null = window.realchat.chat; a; a = a.parentElement) {
        if (a.inert || a.getAttribute('aria-hidden') === 'true' || a.hasAttribute('data-aria-hidden')) out.push('chat hidden');
    }
    return out.join(', ');
});
async function expectUsable(page: Page): Promise<void> {
    await expect.soft.poll(() => blocked(page), 'the page can be used').toBe('');
}
async function expectFocusKept(page: Page): Promise<void> {
    await expect.soft.poll(() => focused(page), 'the focus did not fall on the page').not.toBe('BODY');
}

/** The list handed again, as an app does when its server says something new. */
async function setItems(page: Page, change: 'add' | 'remove' | 'retitle', id = '', title = ''): Promise<void> {
    await page.evaluate(([how, target, text]) => {
        const { list } = window.realchat;
        const items: AparteConversationListItem[] = [...list.conversations];
        list.conversations = how === 'add' ? [{ id: target, title: text, updatedAt: Date.now() }, ...items]
            : how === 'remove' ? items.filter((c) => c.id !== target)
                : items.map((c) => (c.id === target ? { ...c, title: text } : c));
    }, [change, id, title] as const);
}

/** Reads until two reads a moment apart agree. */
async function settled<T>(page: Page, read: () => Promise<T>): Promise<T> {
    let last = await read();
    for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(250);
        const next = await read();
        if (JSON.stringify(next) === JSON.stringify(last)) return next;
        last = next;
    }
    return last;
}

/** Every visible match stands inside the window. */
async function expectOnScreen(page: Page, locator: Locator, what: string): Promise<void> {
    const size = page.viewportSize()!;
    await expect.soft(locator.first(), what).toBeVisible();
    await expect.soft.poll(async () => {
        const out: string[] = [];
        for (const one of await locator.all()) {
            const r = await one.boundingBox();
            if (r && (r.x < -1 || r.y < -1 || r.x + r.width > size.width + 1 || r.y + r.height > size.height + 1)) {
                out.push(`${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
        }
        return out;
    }, `${what}: inside the window`).toEqual([]);
}

/** Puts the whole app in a modal `<dialog>` of its own, as a help widget inside a product is. */
async function inAppDialog(page: Page): Promise<Locator> {
    await page.evaluate(() => {
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', 'The app');
        dialog.style.cssText = 'padding:0;border:0;width:100vw;height:100vh;max-width:none;max-height:none';
        window.appRoot!.before(dialog);
        dialog.append(window.appRoot!);
        dialog.showModal();
    });
    return page.getByRole('dialog', { name: 'The app' });
}

// ─── Every day ───────────────────────────────────────────────────────────────

const gestures: Record<string, (page: Page, kit: Kit) => Promise<void>> = {
    'a message is written and sent': async (page, kit) => {
        await open(page, kit, { query: 'slow' });
        await sendMessage(page, 'Hello');
        await expect.soft(page.getByRole('article', { name: 'Your message' }).last()).toContainText('Hello');
    },
    'Send is clicked, and what is typed next is the next message': async (page, kit) => {
        // The list of models beside Send: a browser's own takes a letter for a choice.
        await open(page, kit);
        await composer(page).click();
        await page.keyboard.type('hello');
        await send(page).click();
        await expect(composer(page)).toBeFocused();
        await page.keyboard.type('better');
        await expect(composer(page)).toHaveText('better');
    },
    'the reply ends and Stop becomes Send again': async (page, kit) => {
        await open(page, kit);
        await composer(page).click();
        await page.keyboard.type('Hello');
        await send(page).click();
        await expect.soft(lastReply(page)).toContainText('at the pace of typing', { timeout: 20_000 });
        await expect.soft(send(page)).toBeVisible({ timeout: 20_000 });
        await expect.soft(stop(page)).toBeHidden();
    },
    'a conversation is renamed, its title selected to be typed over': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c1');
        await item(page, 'Rename').click();
        const field = page.getByRole('textbox', { name: 'Conversation title' });
        await expect(field).toBeFocused();
        expect.soft(await field.evaluate((e: HTMLInputElement) => e.selectionStart === 0 && e.selectionEnd === e.value.length),
            'the whole title is selected').toBe(true);
        await page.keyboard.type('New name');
        await page.keyboard.press('Enter');
        await expect.soft(row(page, 'c1')).toContainText('New name');
    },
    'after a rename the focus is on the renamed row': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c1');
        await item(page, 'Rename').click();
        await expect(page.getByRole('textbox', { name: 'Conversation title' })).toBeFocused();
        await page.keyboard.type('New name');
        await page.keyboard.press('Enter');
        await expect.soft.poll(() => page.evaluate(() => document.activeElement?.closest('[data-conv-id]')?.textContent ?? ''))
            .toContain('New name');
    },
    'a conversation is moved to a group': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c2');
        await item(page, /^Move/).click();
        await item(page, 'Documents').click();
        await expect.soft(page.getByRole('group', { name: 'Documents' }).locator('[data-conv-id="c2"]')).toBeVisible();
    },
    'a conversation is deleted, after the question': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await question(page).getByRole('button', { name: 'Delete' }).click();
        await expect.soft(row(page, 'c3')).toHaveCount(0);
        await expect.soft(question(page)).toBeHidden();
    },
    'a notice says the conversation was deleted': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await question(page).getByRole('button', { name: 'Delete' }).click();
        await expect.soft(page.getByText('Conversation deleted').first()).toBeVisible();
    },
    'after a deletion the focus is on the row that took its place': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await question(page).getByRole('button', { name: 'Delete' }).click();
        await expect(row(page, 'c3')).toHaveCount(0);
        await expect.poll(() => focusIsIn(page, '[data-conv-id="c4"]')).toBe(true);
    },
    'a question cancelled gives the focus back to its row, the list handed again meanwhile': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await setItems(page, 'retitle', 'c7', 'Other');
        await question(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(question(page)).toHaveCount(0);
        await expect.soft(row(page, 'c7')).toContainText('Other');
        await expect.poll(() => focusIsIn(page, '[data-conv-id="c3"]')).toBe(true);
    },
    'a low row renamed does not make a long list scroll': async (page, kit) => {
        await open(page, kit);
        const top = await page.evaluate(() => {
            const pane = window.realchat.column;
            pane.style.height = '220px';
            pane.style.overflowY = 'auto';
            pane.scrollTop = pane.scrollHeight;
            window.scrolled = [];
            pane.addEventListener('scroll', () => window.scrolled!.push(pane.scrollTop));
            return pane.scrollTop;
        });
        expect(top, 'the list scrolls').toBeGreaterThan(100);
        await openMenu(page, 'c11');
        await item(page, 'Rename').click();
        await expect(page.getByRole('textbox', { name: 'Conversation title' })).toBeFocused();
        await page.evaluate(() => { window.scrolled = []; });
        await page.keyboard.type('Low');
        await page.keyboard.press('Enter');
        await expect(row(page, 'c11')).toContainText('Low');
        await expect.poll(() => focusIsIn(page, '[data-conv-id="c11"]')).toBe(true);
        const lowest = await page.evaluate(() => Math.min(window.realchat.column.scrollTop, ...window.scrolled!));
        expect(lowest, 'nor through the first row').toBeGreaterThan(top - 40);
    },
    'a right click on a row opens its menu': async (page, kit) => {
        await open(page, kit);
        await row(page, 'c4').click({ button: 'right' });
        await item(page, 'Pin').click();
        await expect.soft(page.getByRole('group', { name: 'Pinned' }).locator('[data-conv-id="c4"]')).toBeVisible();
    },
    'a choice acts inside the click that makes it': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c4');
        // Safari refuses a copy, and every browser a window, one timer after the click.
        expect(await item(page, 'Pin').evaluate((entry: HTMLElement) => {
            let pinned = false;
            window.realchat.list.addEventListener('aparte-conversation-pin', () => { pinned = true; }, { once: true });
            entry.click();
            return pinned;
        })).toBe(true);
    },
    'a reply is asked again from another model': async (page, kit) => {
        await open(page, kit);
        await lastReply(page).hover();
        await regenerate(page).click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
        await page.evaluate(() => {
            document.addEventListener('aparte-retry', (e) => {
                window.retriedWith = (e as CustomEvent<{ providerId?: string }>).detail.providerId;
            }, { once: true });
        });
        await page.getByRole('menuitem').last().click();
        await expect.soft.poll(() => page.evaluate(() => window.retriedWith)).toBe('beta');
    },
};

// ─── What tries to break them ────────────────────────────────────────────────

const attacks: Record<string, (page: Page, kit: Kit) => Promise<void>> = {
    'the keyboard alone: rename, delete, send, regenerate': async (page, kit) => {
        await open(page, kit);
        const key = async (name: string): Promise<void> => {
            await page.keyboard.press(name);
            await page.waitForTimeout(45); // a person's pace: a kit draws a turn later
        };
        /** Presses `name` until the focus is inside `selector`; says whether it got there. */
        const reach = async (selector: string, name = 'Tab', most = 90): Promise<boolean> => {
            for (let i = 0; i < most; i++) {
                if (await focusIsIn(page, selector)) return true;
                await key(name);
            }
            return false;
        };
        const arrowTo = async (label: RegExp): Promise<void> => {
            for (let i = 0; i < 9 && !label.test(await focused(page)); i++) await key('ArrowDown');
            expect.soft(await focused(page), 'the arrows reach the entry').toMatch(label);
        };
        await page.evaluate(() => {
            document.body.tabIndex = -1;
            document.body.focus();
            document.body.removeAttribute('tabindex');
        });
        expect(await reach('[data-conv-id="c1"] [data-aparte-part="trigger"]'), 'Tab reaches a row’s menu button').toBe(true);
        await key('Enter');
        await expect.soft.poll(() => focusIsIn(page, '[role=menu]'), 'Enter opens, the focus in the menu').toBe(true);
        await arrowTo(/^Rename/);
        await key('Enter');
        await expect.soft(page.getByRole('textbox', { name: 'Conversation title' })).toBeFocused();
        await page.keyboard.type('Keyboard');
        await page.keyboard.press('Enter');
        await expect.soft.poll(() => focused(page), 'the renamed row has the focus').toContain('Keyboard');

        await reach('[data-conv-id="c2"] [data-aparte-part="trigger"]');
        await key('Enter');
        await expect.soft.poll(() => focusIsIn(page, '[role=menu]')).toBe(true);
        await arrowTo(/^Delete/);
        await key('Enter');
        await expect.soft.poll(() => focused(page), 'the question opens on the safe answer').toMatch(/^Cancel/);
        await key('Tab');
        if (!/^Delete/.test(await focused(page))) await key('Tab');
        expect.soft(await focused(page), 'Tab goes to Delete').toMatch(/^Delete/);
        await key('Enter');
        await expect.soft(row(page, 'c2')).toHaveCount(0);
        await expectFocusKept(page);

        expect.soft(await reach('aparte-composer-input'), 'Tab reaches the message box').toBe(true);
        await page.keyboard.type('Hello');
        await page.keyboard.press('Enter');
        await expect.soft(stop(page), 'sent').toBeVisible();
        await expect.soft(send(page)).toBeVisible({ timeout: 30_000 });

        expect.soft(await reach('aparte-chat-bubble [data-aparte-part]', 'Shift+Tab', 40), 'Shift+Tab reaches the last message’s actions').toBe(true);
        // From its start: a row need not go round at its end.
        await key('Home');
        for (let i = 0; i < 8 && !(await focusIsIn(page, '[data-aparte-part="custom:regenerate-with"]')); i++) await key('ArrowRight');
        await key('Enter');
        await expect.soft.poll(() => focusIsIn(page, '[role=menu]'), '"Regenerate with" opens').toBe(true);
        await key('Escape');
        await expect.soft.poll(() => focusIsIn(page, '[data-aparte-part="custom:regenerate-with"]'), 'Escape gives the focus back').toBe(true);
    },
    'typing right after Rename loses no letter': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c1');
        await item(page, 'Rename').click();
        // The point: sooner than any exit a kit would time itself. Playwright's WebKit draws on the
        // processor, and takes longer than that to show a field.
        await page.waitForTimeout(page.context().browser()!.browserType().name() === 'webkit' ? 150 : 40);
        await page.keyboard.type('XYZ', { delay: 20 });
        await expect.soft(page.getByRole('textbox', { name: 'Conversation title' })).toHaveValue('XYZ');
        await page.keyboard.press('Enter');
        await expect.soft(row(page, 'c1')).toContainText('XYZ');
    },
    'a menu opens and stays beside its button, in a thread held at its end': async (page, kit) => {
        await open(page, kit);
        // From shorter than the window to longer, the end not on a whole pixel in one of them.
        for (const n of [2, 4, 6, 8]) {
            await page.evaluate((many) => window.realchat.load(many), n);
            await page.waitForTimeout(400);
            await regenerate(page).click();
            await page.waitForTimeout(400);
            await expect.soft(page.getByRole('menu').first(), `${n} messages: the menu is still there`).toBeVisible();
            await closeMenus(page);
        }
    },
    'with less motion asked, a menu opens beside its button': async (page, kit) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page, kit);
        for (const id of ['c1', 'c5']) {
            await openMenu(page, id);
            await page.waitForTimeout(300);
            const button = (await rowTrigger(page, id).boundingBox())!;
            const menu = (await page.getByRole('menu').first().boundingBox())!;
            const beside = (from: number, size: number, at: number, long: number): number => Math.max(from - (at + long), at - (from + size), 0);
            expect.soft(beside(menu.x, menu.width, button.x, button.width), `${id}: not off to a side`).toBeLessThan(12);
            expect.soft(beside(menu.y, menu.height, button.y, button.height), `${id}: not above nor below`).toBeLessThan(12);
            await closeMenus(page);
        }
    },
    'a menu open while a reply is written': async (page, kit) => {
        await open(page, kit, { query: 'slow' });
        await sendMessage(page, 'Hello');
        await openMenu(page, 'c3');
        const menu = page.getByRole('menu').first();
        const before = (await menu.boundingBox())!;
        await page.waitForTimeout(200); // the reply writes meanwhile
        const after = await menu.boundingBox();
        expect.soft(after && Math.abs(after.x - before.x) < 12 && Math.abs(after.y - before.y) < 12, 'the menu stays in place').toBe(true);
        await expect.soft(writing(page), 'the reply is still being written').toBeVisible();
        await page.keyboard.press('Escape');
        await expect.soft(menu).toBeHidden();
        await page.waitForTimeout(400);
        await expect.soft(writing(page), 'Escape closed the menu and did not stop the reply').toBeVisible();
        await expect(send(page)).toBeVisible({ timeout: 30_000 });
        await lastReply(page).hover();
        await regenerate(page).click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
        await page.evaluate(() => { window.realchat.showToast('A notice'); });
        await page.waitForTimeout(150);
        await expect.soft(page.getByRole('menuitem').first(), 'a notice arrives, the menu stays').toBeVisible();
    },
    'the list and the thread change under a question': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await setItems(page, 'add', 'new', 'New one');
        await page.evaluate(async () => {
            window.realchat.list.setAttribute('active-id', 'c5');
            await window.realchat.load(30);
        });
        await expect.soft(question(page), 'the question stays').toHaveCount(1);
        await question(page).getByRole('button', { name: 'Delete' }).click();
        await expect.soft(row(page, 'c3'), 'the right row goes').toHaveCount(0);
        await expect.soft(row(page, 'c2')).toHaveCount(1);
        await expect.soft(row(page, 'c4')).toHaveCount(1);
        await expectUsable(page);
        await expectFocusKept(page);
    },
    'the conversation of an open question disappears': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await setItems(page, 'remove', 'c3');
        await expect.soft(question(page), 'the question goes with it').toHaveCount(0);
        await expectUsable(page);
        await expectFocusKept(page);
        await row(page, 'c5').click();
    },
    'the row of an open menu is removed': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c3');
        await setItems(page, 'remove', 'c3');
        await expect.soft(row(page, 'c3')).toHaveCount(0);
        await expect.soft(page.getByRole('menu'), 'its menu goes with it').toHaveCount(0);
        await expectUsable(page);
        await expectFocusKept(page);
    },
    'the list is drawn again under an open menu, then under a rename': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c3');
        // The rows wait for the menu to close; what the menu does is up to date at once.
        await setItems(page, 'retitle', 'c3', 'Title from the server');
        await expect.soft(page.getByRole('menu'), 'the menu stays').toHaveCount(1);
        await item(page, 'Rename').click();
        const field = page.getByRole('textbox', { name: 'Conversation title' });
        await expect.soft(field, 'the rename starts from the current title').toHaveValue('Title from the server');
        await expect(field).toBeFocused();
        await page.keyboard.type('Being typed');
        await setItems(page, 'retitle', 'c7', 'Other');
        await page.waitForTimeout(100);
        await expect.soft(field, 'the typing survives another update').toHaveValue('Being typed');
        await expect.soft(field).toBeFocused();
        await page.keyboard.press('Escape');
        await expect.soft(row(page, 'c3')).toContainText('Title from the server');
        await expect.soft(row(page, 'c7'), 'and that update shows once the rename is over').toContainText('Other');
        await expectUsable(page);
    },
    'the kit changes under an open menu': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c3');
        await page.evaluate(() => {
            window.kitBefore = window.realchat.config.getKit();
            window.realchat.config.setKit(null);
        });
        await expect.soft.poll(() => page.getByRole('menu').count(), 'one menu at most').toBeLessThanOrEqual(1);
        await expectUsable(page);
        await expectFocusKept(page);
        await page.keyboard.press('Escape');
        await expect.soft(page.getByRole('menu')).toHaveCount(0);
        await page.evaluate(() => window.realchat.config.setKit(window.kitBefore ?? null));
        await expect.soft(page.locator('aparte-composer-send [data-aparte-part]'), 'a single Send').toHaveCount(1);
        await expect.soft.poll(() => page.evaluate(() => window.realchat.mountedRoles().stray.length), 'no box left behind').toBe(0);
        await openMenu(page, 'c4');
        await expect.soft(page.getByRole('menu'), 'the menu opens after the way back').toHaveCount(1);
    },
    'the kit changes under a question': async (page, kit) => {
        await open(page, kit);
        await ask(page, 'c3');
        await page.evaluate(() => window.realchat.config.setKit(null));
        await expect.soft(question(page), 'the question is still asked').toHaveCount(1);
        await question(page).getByRole('button', { name: 'Delete' }).click();
        await expect.soft(row(page, 'c3'), 'answering deletes').toHaveCount(0);
        await expectUsable(page);
    },
    'theme and language change under an open menu': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c3');
        const colours = (): Promise<string> => item(page, /\S/).evaluate((e) => {
            let ground = '';
            // Not the entry's own: it comes and goes with the focus.
            for (let a: Element | null = e.closest('[role=menu]'); a && !ground; a = a.parentElement) {
                const c = getComputedStyle(a).backgroundColor;
                if (!/, 0\)|\/ 0\)|transparent/.test(c)) ground = c;
            }
            return `${getComputedStyle(e).color} on ${ground}`;
        });
        await page.evaluate(() => {
            document.documentElement.classList.add('dark');
            document.documentElement.dataset['aparteTheme'] = 'dark';
        });
        const stillOpen = await page.getByRole('menu').count() > 0;
        const whileOpen = stillOpen ? await settled(page, colours) : '';
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await openMenu(page, 'c3');
        if (stillOpen) expect.soft(whileOpen, 'the open menu took the theme').toBe(await settled(page, colours));
        await page.evaluate(() => {
            const { config } = window.realchat;
            config.setLocale({ ...config.getLocale(), renameConversation: 'RENAME-XX', deleteConversation: 'DELETE-XX' });
        });
        await page.waitForTimeout(300); // the menu may stay or close: both are fine
        if (await page.getByRole('menu').count() === 0) await openMenu(page, 'c3');
        await expect.soft(item(page, /-XX/), 'the words follow').toBeVisible();
        await page.keyboard.press('Escape');
        await expectUsable(page);
    },
    'the chat is taken off the page and put back': async (page, kit) => {
        await open(page, kit, { query: 'slow' });
        await openMenu(page, 'c3');
        await page.evaluate(() => {
            window.home = window.appRoot!.parentElement!;
            window.appRoot!.remove();
        });
        await expect.soft(page.getByRole('menu'), 'no orphan menu').toHaveCount(0);
        await expect.soft.poll(() => page.evaluate(() => window.realchat.mountedRoles().live), 'no role kept alive off the page').toBeLessThanOrEqual(1);
        await expectUsable(page);
        await page.evaluate(() => { window.home!.append(window.appRoot!); });
        await expect.soft.poll(() => page.evaluate(() => {
            const counts = [...window.realchat.viewport.querySelectorAll('aparte-chat-bubble')]
                .filter((b) => { const r = b.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })
                .map((b) => b.querySelectorAll('[role=toolbar] [data-aparte-part]').length);
            return counts.length > 0 && counts.every((n) => n > 0);
        }), 'the visible action bars are back').toBe(true);
        await expect.soft(page.locator('aparte-composer-send [data-aparte-part]'), 'Send is back').toHaveCount(1);
        await expect.soft(picker(page), 'the model selector is back').toBeVisible();
        await openMenu(page, 'c4');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await sendMessage(page, 'Again');
    },
    'a double click deletes once': async (page, kit) => {
        await open(page, kit);
        await page.evaluate(() => {
            window.deleted = 0;
            window.realchat.list.addEventListener('aparte-conversation-delete', () => { window.deleted!++; });
        });
        await openMenu(page, 'c3');
        await item(page, /^Delete/).dblclick();
        await expect.soft(question(page), 'one question').toHaveCount(1);
        await page.waitForTimeout(500); // nothing more must happen
        expect.soft(await page.evaluate(() => window.deleted), 'and nothing deleted').toBe(0);
        await question(page).getByRole('button', { name: 'Delete' }).dblclick();
        await expect.soft(row(page, 'c3')).toHaveCount(0);
        await page.waitForTimeout(500);
        expect.soft(await page.evaluate(() => window.deleted), 'a single act').toBe(1);
        await expectUsable(page);
    },
    'an app that closes the chat on an outside click sees none': async (page, kit) => {
        await open(page, kit);
        await page.evaluate(() => {
            const root = window.appRoot!;
            window.outside = [];
            window.freeEscapes = 0;
            const note = (e: Event): void => { if (!e.composedPath().includes(root)) window.outside!.push(`${e.type}${e.target === document.documentElement ? ' on the page itself' : ''}`); };
            document.addEventListener('pointerdown', note, true);
            document.addEventListener('click', note);
            document.addEventListener('focusin', note);
            window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) window.freeEscapes!++; });
        });
        await openMenu(page, 'c3');
        await item(page, 'Pin').click();
        await expect(page.getByRole('menu')).toHaveCount(0);
        await page.waitForTimeout(300); // the focus is given back after the menu has left
        const known = limits().clicksOutside;
        expect.soft((await page.evaluate(() => [...new Set(window.outside)])).filter((type) => !known.includes(type)), 'nothing seen outside the app').toEqual([]);
        await openMenu(page, 'c4');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        expect.soft(await page.evaluate(() => window.freeEscapes), 'the menu’s Escape is not free').toBe(0);
    },
    'a narrow window and a 200 % zoom': async (page, kit) => {
        await open(page, kit);
        // 550×400 is what a 1100×800 window shows at 200 %.
        for (const [name, width, height] of [['360 px', 360, 640], ['200 %', 550, 400]] as const) {
            await page.setViewportSize({ width, height });
            await openMenu(page, 'c4');
            await expectOnScreen(page, page.getByRole('menu'), `${name}: the menu`);
            await item(page, /^Move/).click();
            await expect.soft(item(page, 'Documents'), `${name}: the sub-menu’s entry shows`).toBeVisible();
            await expectOnScreen(page, page.getByRole('menu'), `${name}: the sub-menu`);
            await closeMenus(page);
            await ask(page, 'c4');
            await expectOnScreen(page, question(page), `${name}: the question`);
            await page.keyboard.press('Escape');
            await expect(question(page)).toHaveCount(0);
            // Without its column of conversations, as an app folds it away on a phone.
            await page.evaluate(() => {
                const column = window.realchat.column;
                window.template = column.parentElement!.style.cssText;
                column.style.display = 'none';
                column.parentElement!.style.gridTemplate = 'minmax(0, 1fr) / minmax(0, 1fr)';
            });
            if (await picker(page).evaluate((e) => e.tagName !== 'SELECT')) {
                await picker(page).click();
                await expectOnScreen(page, page.getByRole('listbox'), `${name}: the list of models`);
                await page.keyboard.press('Escape');
                await expect(page.getByRole('listbox')).toHaveCount(0);
            }
            expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scrolling`).toBe(true);
            await page.evaluate(() => {
                const column = window.realchat.column;
                column.style.display = '';
                column.parentElement!.style.cssText = window.template!;
            });
        }
    },
    '50 changes of thread, a menu left open': async (page, kit) => {
        test.slow();
        await open(page, kit);
        const turn = async (times: number): Promise<void> => {
            for (let i = 0; i < times; i++) {
                if (i % 5 === 0) {
                    await lastReply(page).hover();
                    // The thread may be on its way out: a miss is fine, what is left behind is not.
                    await regenerate(page).click({ timeout: 1500 }).catch(() => {});
                }
                await page.evaluate(async (k) => {
                    window.realchat.list.setAttribute('active-id', `c${k % 9}`);
                    await window.realchat.load(20 + (k % 3) * 10);
                }, i);
            }
            await page.evaluate(() => window.realchat.load(40));
        };
        const count = () => settled(page, () => page.evaluate(() => ({
            ...window.realchat.count(),
            stray: window.realchat.mountedRoles().stray.length,
            all: document.querySelectorAll('*').length,
        })));
        await turn(5);
        const before = await count();
        await turn(50);
        const after = await count();
        expect.soft(after.live, 'as many roles').toBe(before.live);
        expect.soft(after.stray, 'none astray').toBe(0);
        // Fewer is no leak: the first count may still hold what the kit had not taken away.
        expect.soft(after.all - before.all, `no node left behind (${before.all} then ${after.all})`).toBeLessThan(30);
        await expectUsable(page);
        await expect.soft(page.getByRole('menu'), 'no menu left').toHaveCount(0);
    },
    'no serious axe violation on any open surface': async (page, kit) => {
        test.slow(); // seven scans
        await open(page, kit);
        /** `over`: something is open that keeps the rest of the page out of reach. */
        const scan = async (surface: string, over = false): Promise<void> => {
            const known = over ? limits().axeUnderneath : [];
            expect.soft((await gatedViolations(page)).filter((v) => !known.includes(v.id)), surface).toEqual([]);
        };
        await scan('nothing open');
        await openMenu(page, 'c3');
        await scan('the menu', true);
        await item(page, /^Move/).click();
        await expect(item(page, 'Documents')).toBeVisible();
        await scan('the sub-menu', true);
        await closeMenus(page);
        await expect(page.getByRole('menu')).toHaveCount(0);
        await ask(page, 'c3');
        await scan('the question', true);
        await page.keyboard.press('Escape');
        await expect(question(page)).toHaveCount(0);
        await picker(page).click();
        await scan('the list of models', true);
        await page.keyboard.press('Escape');
        await openMenu(page, 'c4');
        await item(page, 'Rename').click();
        await expect(page.getByRole('textbox', { name: 'Conversation title' })).toBeFocused();
        await scan('the rename field');
        await page.keyboard.press('Escape');
        await page.evaluate(() => { window.realchat.showToast('A notice', { tone: 'danger' }); });
        await expect(page.getByText('A notice')).toBeVisible();
        await scan('a notice');
    },
    'the "Delete?" question fits a 640×360 window': async (page, kit) => {
        await open(page, kit);
        await page.setViewportSize({ width: 640, height: 360 });
        await ask(page, 'c1');
        await expectOnScreen(page, question(page), 'the question');
        const cancel = question(page).getByRole('button', { name: 'Cancel' });
        const remove = question(page).getByRole('button', { name: 'Delete' });
        await expectOnScreen(page, cancel, 'Cancel');
        await expectOnScreen(page, remove, 'Delete');
        await cancel.click({ trial: true });
        await remove.click();
        await expect.soft(row(page, 'c1')).toHaveCount(0);
    },
    'opening a row’s menu, then the question, moves nothing on the page': async (page, kit) => {
        await open(page, kit, { query: 'n=20', messages: 0 });
        await expect(page.locator('aparte-chat-bubble')).toHaveCount(20);
        await row(page, 'c3').hover();
        const boxes = () => page.evaluate(() => [window.realchat.chat, window.realchat.list].map((e) => {
            const r = e.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height];
        }));
        const before = await settled(page, boxes);
        // Every shift counts, the ones right after a click too. Not every engine can tell.
        await page.evaluate(() => {
            window.shifts = [];
            if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift')) return;
            new PerformanceObserver((entries) => {
                for (const entry of entries.getEntries()) {
                    const shift = entry as PerformanceEntry & { value: number; sources: { node: Node | null }[] };
                    const moved = shift.sources.map((s) => (s.node instanceof Element ? s.node : s.node?.parentElement)?.tagName ?? '?');
                    window.shifts!.push(`${shift.value.toFixed(4)} ${moved.join()}`);
                }
            }).observe({ type: 'layout-shift' });
        });
        await rowTrigger(page, 'c3').click();
        await item(page, /^Delete/).click();
        await expect(question(page)).toBeVisible();
        await page.waitForTimeout(400); // a late shift is a shift
        expect.soft(await page.evaluate(() => window.shifts), 'no layout shift').toEqual([]);
        expect.soft(await boxes(), 'the chat and the list are where they were').toEqual(before);
    },
    'Copy puts the message on the clipboard': async (page, kit) => {
        // Without a window, Chromium asks before a page writes in the clipboard; the others do not.
        if (page.context().browser()?.browserType().name() === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        await open(page, kit, { messages: 2 });
        await lastReply(page).hover();
        await lastReply(page).getByRole('button', { name: 'Copy', exact: true }).click();
        // Read back by pasting, which asks for nothing.
        await composer(page).click();
        await page.keyboard.press('ControlOrMeta+V');
        await expect.soft(composer(page)).toHaveText('Here is a rather short answer.');
    },
    'in the app’s dialog, Escape in a row’s menu closes the menu only': async (page, kit) => {
        await open(page, kit);
        const app = await inAppDialog(page);
        await openMenu(page, 'c1');
        await page.keyboard.press('Escape');
        await expect.soft(page.getByRole('menu')).toHaveCount(0);
        await page.waitForTimeout(350); // the dialog must not follow
        await expect.soft(app).toBeVisible();
        // And an entry can be clicked there, above the dialog.
        await openMenu(page, 'c1');
        await item(page, 'Rename').click();
        await expect.soft(page.getByRole('textbox', { name: 'Conversation title' })).toBeFocused();
    },
    'in the app’s dialog, Escape in the rename field closes the field only': async (page, kit) => {
        await open(page, kit);
        const app = await inAppDialog(page);
        await openMenu(page, 'c1');
        await item(page, 'Rename').click();
        const field = page.getByRole('textbox', { name: 'Conversation title' });
        await expect(field).toBeFocused();
        await page.keyboard.press('Escape');
        await expect.soft(field).toBeHidden();
        await page.waitForTimeout(350);
        await expect.soft(app).toBeVisible();
    },
    'in the dialog of a library that hears Escape first, an edited message ends its edit only': async (page, kit) => {
        await open(page, kit, { messages: 2 });
        // Radix and Zag listen on the document, Mantine on the window, all in the capture phase.
        await page.evaluate(() => {
            const dialog = document.createElement('div');
            dialog.setAttribute('role', 'dialog');
            window.appRoot!.before(dialog);
            dialog.append(window.appRoot!);
            window.appClosed = 0;
            for (const on of [document, window]) on.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') window.appClosed!++; }, true);
        });
        const message = page.getByRole('article', { name: 'Your message' }).last();
        await message.hover();
        await message.getByRole('button', { name: 'Edit message' }).click();
        const editor = message.getByRole('textbox');
        await expect(editor).toBeFocused();
        await page.keyboard.press('Escape');
        await expect.soft(editor).toBeHidden();
        expect.soft(await page.evaluate(() => window.appClosed), 'the app’s dialog heard nothing').toBe(0);
        await page.keyboard.press('Escape');
        expect.soft(await page.evaluate(() => window.appClosed), 'the next one is its own').toBeGreaterThan(0);
    },
    'in the app’s dialog, Escape in an edited message ends the edit only': async (page, kit) => {
        await open(page, kit, { messages: 2 });
        const app = await inAppDialog(page);
        const message = page.getByRole('article', { name: 'Your message' }).last();
        await message.hover();
        await message.getByRole('button', { name: 'Edit message' }).click();
        const editor = message.getByRole('textbox');
        await expect(editor).toBeFocused();
        await page.keyboard.press('Escape');
        await expect.soft(editor).toBeHidden();
        await page.waitForTimeout(350);
        await expect.soft(app).toBeVisible();
    },
};

for (const kit of KITS) {
    for (const [title, play] of Object.entries({ ...gestures, ...attacks })) {
        test(`[${kit}] ${title}`, async ({ page }) => {
            await play(page, kit);
        });
    }
}

// ─── The app's own tree ──────────────────────────────────────────────────────

test('[app] the kit reads what the app provides above the chat', async ({ page }) => {
    await open(page, 'app');
    await expect(page.locator('aparte-composer-send [data-workspace]')).toHaveAttribute('data-workspace', 'acme');
    await ask(page, 'c3');
    await page.keyboard.press('Escape');
    await expect(question(page)).toBeHidden();
});

test('[app] in the app’s own dialog, Escape answers what is inside first', async ({ page }) => {
    await open(page, 'app', { query: 'dialog', messages: 2 });
    const app = (): Promise<string | undefined> => page.evaluate(() => document.documentElement.dataset['appDialog']);
    const still = async (what: string): Promise<void> => {
        await page.waitForTimeout(350); // the app's dialog must not follow
        expect.soft(await app(), what).toBe('true');
    };
    expect(await app()).toBe('true');
    await openMenu(page, 'c1');
    await page.keyboard.press('Escape');
    await expect.soft(page.getByRole('menu')).toHaveCount(0);
    await still('after a menu');
    await openMenu(page, 'c1');
    await item(page, 'Rename').click();
    const field = page.getByRole('textbox', { name: 'Conversation title' });
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.soft(field).toBeHidden();
    await still('after the rename field');
    await ask(page, 'c1');
    await page.keyboard.press('Escape');
    await expect.soft(question(page)).toHaveCount(0);
    await still('after the question');
    // And the dialog does listen, once a tooltip on the button that has the focus again took its own.
    if (await page.getByRole('tooltip').filter({ visible: true }).count()) await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(app).toBe('false');
});

test('[app] the chat follows the theme of the app, not that of the system', async ({ page }) => {
    for (const [system, query] of [['dark', ''], ['light', 'dark']] as const) {
        await page.emulateMedia({ colorScheme: system });
        await open(page, 'app', { query });
        const low = await page.evaluate(() => {
            const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
            const probe = window.realchat.chat.appendChild(document.createElement('i'));
            const light = (color: string): number => {
                probe.style.color = color;
                paint.clearRect(0, 0, 1, 1);
                paint.fillStyle = getComputedStyle(probe).color;
                paint.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
            };
            const found = [['text', 'bg'], ['text-muted', 'bg'], ['primary-ink', 'surface-1'], ['error-ink', 'surface-1'], ['neutral-ink', 'surface-1'], ['error-text', 'error-bg']].map(([ink, ground]) => {
                const [a, b] = [light(`var(--aparte-${ink})`), light(`var(--aparte-${ground})`)];
                return { what: `${ink} on ${ground}`, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
            });
            probe.remove();
            return found.filter((f) => f.ratio < 4.5).map((f) => `${f.what}: ${f.ratio.toFixed(2)}`);
        });
        expect.soft(low, `a ${query || 'light'} app on a ${system} system`).toEqual([]);
    }
});

// ─── A library that does less ───────────────────────────────────────────────

test('[vanilla] a library that gives no focus back: the row has it again', async ({ page }) => {
    await open(page, 'vanilla');
    await page.evaluate(() => {
        const { config, defineKit } = window.realchat;
        config.setKit(defineKit({
            contract: 1, name: 'careless', roles: {
                menu: (box, first, slot) => {
                    let props = first;
                    const button = box.appendChild(document.createElement('button'));
                    button.dataset['apartePart'] = 'trigger';
                    button.addEventListener('click', () => props.onOpenChange(true, 'trigger'));
                    let menu: HTMLElement | null = null;
                    const draw = (): void => {
                        button.setAttribute('aria-label', props.trigger?.label ?? 'Menu');
                        if (props.open && !menu) {
                            menu = slot.layer.appendChild(document.createElement('div'));
                            menu.setAttribute('role', 'menu');
                            menu.style.cssText = 'position:fixed;top:0;left:0';
                            menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); props.onOpenChange(false, 'escape'); } });
                        }
                        menu?.replaceChildren(...(props.entries ?? []).flatMap((entry) => {
                            if (entry.kind !== 'item') return [];
                            const el = document.createElement('button');
                            el.setAttribute('role', 'menuitem');
                            el.textContent = entry.label;
                            el.addEventListener('click', () => props.onAct(entry.id));
                            return [el];
                        }));
                        if (props.open) menu?.querySelector('button')?.focus();
                        // Taken away with the focus in it: it falls on the page.
                        if (!props.open && menu) { menu.remove(); menu = null; props.onClosed(); }
                        slot.ready();
                    };
                    draw();
                    return { update(next) { props = next; draw(); }, destroy() { menu?.remove(); button.remove(); } };
                },
            },
        }));
    });
    await openMenu(page, 'c3');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect.poll(() => focusIsIn(page, '[data-conv-id="c3"] [data-aparte-part="trigger"]')).toBe(true);
});

// ─── Our looks ───────────────────────────────────────────────────────────────

for (const kit of OUR_LOOKS) {
    test(`[${kit}] the app’s button reset does not undress the chat’s buttons`, async ({ page }) => {
        await open(page, kit);
        const look = (locator: Locator): Promise<string> => locator.evaluate((e) => {
            const s = getComputedStyle(e);
            const r = e.getBoundingClientRect();
            return `${Math.round(r.width)}x${Math.round(r.height)} ${s.backgroundColor} ${s.borderRadius} ${s.padding}`;
        });
        const worn = async () => ({
            send: await look(send(page)),
            copy: await look(lastReply(page).getByRole('button', { name: 'Copy', exact: true })),
            model: await look(picker(page)),
        });
        const before = await settled(page, worn);
        await page.addStyleTag({ content: 'button,input,select,textarea{background:none;border:0;border-radius:0;padding:0;margin:0;font:inherit;color:inherit}' });
        expect.soft(await settled(page, worn)).toEqual(before);
    });

    test.describe(() => {
        test.use({ hasTouch: true });
        test(`[${kit}] under a finger, a message’s actions, a row’s "⋯" and Send are 44 px`, async ({ page, browserName }) => {
            test.skip(browserName === 'firefox', 'no touch emulation in Firefox');
            await open(page, kit);
            expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the pointer is coarse').toBe(true);
            const actions = await lastReply(page).getByRole('toolbar').getByRole('button').all();
            expect(actions.length, 'the reply has actions').toBeGreaterThan(0);
            for (const button of [...actions, rowTrigger(page, 'c0'), send(page)]) {
                const name = await button.getAttribute('aria-label') ?? await button.innerText();
                const box = await button.boundingBox();
                expect.soft(Math.round(box?.height ?? 0), `${name}: height`).toBeGreaterThanOrEqual(44);
                expect.soft(Math.round(box?.width ?? 0), `${name}: width`).toBeGreaterThanOrEqual(44);
            }
        });
    });

    test(`[${kit}] in forced colours, a pressed thumb does not look like the other`, async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'forced colours are emulated in Chromium only');
        await page.emulateMedia({ forcedColors: 'active' });
        await open(page, kit, { messages: 2 });
        const up = lastReply(page).getByRole('button', { name: 'Good response' });
        const down = lastReply(page).getByRole('button', { name: 'Bad response' });
        await lastReply(page).hover();
        await up.click();
        await expect.soft(up).toHaveAttribute('aria-pressed', 'true');
        await composer(page).click(); // neither hovered nor focused
        const ground = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
        await expect.soft.poll(async () => await ground(up) !== await ground(down), 'the two grounds differ').toBe(true);
    });
}
