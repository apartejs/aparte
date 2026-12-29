import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { AparteConversationListItem, AparteElicitationRequest } from '@aparte/core';
import { pressToMove } from '../helpers/actions.js';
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
        /** The last question put to the person, and how it stands. */
        asked?: { stop: AbortController; state: 'open' | 'ended'; answer?: unknown };
        home?: HTMLElement;
        hints?: { met: number; shown: string[] };
        menuOpened?: boolean;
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
        const { noise } = limits();
        // The page has no store of conversations, which the chat of a wrapper says when a row is chosen.
        // `[JavaScript Warning:` is Firefox's own note on the code of a library, not a word of the page.
        expect(heard.filter((t) => !/ResizeObserver loop|favicon|\[ConversationController\] unknown id or no manager|\[JavaScript Warning:/.test(t) && !noise?.test(t)), 'no page error, no console warning').toEqual([]);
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
const composer = (page: Page): Locator => page.getByRole('textbox', { name: 'Type a message…' });
const send = (page: Page): Locator => page.getByRole('button', { name: 'Send', exact: true }).first();
const stop = (page: Page): Locator => page.getByRole('button', { name: 'Stop', exact: true }).first();
/** The same, for a page a library hides from the accessibility tree while its menu is open. */
const writing = (page: Page): Locator => page.locator('aparte-composer-send[data-act="stop"]');
const lastReply = (page: Page): Locator => page.getByRole('article', { name: 'Assistant reply' }).last();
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
    'deleted from the keyboard, the list handed a turn later as a framework does: the focus is on the row that took its place': async (page, kit) => {
        await open(page, kit);
        await page.evaluate(() => {
            const { list } = window.realchat;
            list.parentElement!.addEventListener('aparte-conversation-delete', (e) => {
                e.stopImmediatePropagation();
                const { id } = (e as CustomEvent<{ id: string }>).detail;
                setTimeout(() => { list.conversations = list.conversations.filter((c) => c.id !== id); }, 0);
            }, true);
        });
        await ask(page, 'c3');
        await question(page).getByRole('button', { name: 'Delete' }).focus();
        await page.keyboard.press('Enter');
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
        // A reply at the pace of typing ends between two looks on a busy machine, and its Stop is never seen.
        await open(page, kit, { query: 'slow' });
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
        for (let i = 0; i < 8 && !(await focusIsIn(page, '[data-aparte-part="custom:regenerate-with"]')); i++) await pressToMove(page, 'ArrowRight');
        await key('Enter');
        await expect.soft.poll(() => focusIsIn(page, '[role=menu]'), '"Retry with" opens').toBe(true);
        await key('Escape');
        await expect.soft.poll(() => focusIsIn(page, '[data-aparte-part="custom:regenerate-with"]'), 'Escape gives the focus back').toBe(true);
    },
    'a second press on the button of a menu closes it': async (page, kit) => {
        await open(page, kit);
        await openMenu(page, 'c1');
        // Where the button is, whatever a library lays over the page meanwhile.
        const at = (await rowTrigger(page, 'c1').boundingBox())!;
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await expect.soft(page.getByRole('menu'), 'and does not open it again').toHaveCount(0);
        await expect.soft(rowTrigger(page, 'c1')).toHaveAttribute('aria-expanded', 'false');
        await rowTrigger(page, 'c1').click();
        await expect.soft(page.getByRole('menu').first(), 'a third one opens it').toBeVisible();
    },
    'Escape that cancels a word being composed closes nothing': async (page, kit) => {
        await open(page, kit);
        if (await picker(page).evaluate((e) => e.tagName === 'SELECT')) return;
        await picker(page).click();
        const list = page.getByRole('listbox');
        await expect(list).toBeVisible();
        // The two ways a browser says it: Safari sends the key once the word is gone, with 229 alone.
        for (const said of [{ isComposing: true }, { keyCode: 229 }]) await page.evaluate((how) => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true, ...how }));
        }, said);
        await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
        // On the button, or on the field inside the box a library draws.
        await expect.soft(picker(page).locator('xpath=descendant-or-self::*[@aria-expanded]').first()).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect.soft(list, 'the real one closes the list').toHaveCount(0);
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
    'a thread at rest does not move when something is drawn in it': async (page, kit) => {
        await open(page, kit);
        for (const n of [2, 4, 6, 8]) {
            await page.evaluate((many) => window.realchat.load(many), n);
            await page.waitForTimeout(700); // the messages above have taken their height
            // What a library does on a press: the ripple of a button. A thread that moves then takes the button from
            // under the pointer, and the click with it. Not by a pixel either: that one waits for the same press.
            const moved = await regenerate(page).evaluate(async (button) => {
                const top = (): number => button.getBoundingClientRect().top, from = top();
                const drawn = button.appendChild(document.createElement('i'));
                for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
                drawn.remove();
                return Math.round(top() - from);
            });
            expect.soft(moved, `${n} messages`).toBe(0);
        }
    },
    'a menu opens and stays beside its button, in a thread held at its end': async (page, kit) => {
        await open(page, kit);
        // From shorter than the window to longer, the end not on a whole pixel in one of them.
        for (const n of [2, 4, 6, 8]) {
            await page.evaluate((many) => window.realchat.load(many), n);
            await page.waitForTimeout(400);
            // One that is not there was never opened, or was closed: the failure says which, and when.
            const heard = await regenerate(page).evaluateHandle((button) => {
                const said: string[] = [], from = performance.now();
                new MutationObserver(() => said.push(`${button.getAttribute('aria-expanded')} at ${Math.round(performance.now() - from)} ms`)).observe(button, { attributeFilter: ['aria-expanded'] });
                button.addEventListener('click', () => said.push(`clicked at ${Math.round(performance.now() - from)} ms`), true);
                return said;
            });
            await regenerate(page).click();
            await page.waitForTimeout(400);
            const said = (await heard.jsonValue()).join(', ') || 'no click heard';
            await expect.soft(page.getByRole('menu').first(), `${n} messages: the menu is still there (${said})`).toBeVisible();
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
        const colours = (): Promise<string> => item(page, /\S/).evaluate(async (e) => {
            // Two reads alike are not enough: a slow machine draws one frame of a change for that long.
            const moving = document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished);
            // One that another takes over may never say it is done.
            await Promise.race([Promise.allSettled(moving), new Promise((done) => { setTimeout(done, 1500); })]);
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
            // A hover scrolls what it hovers into view, on a page still starting: the rows drawn are
            // counted from one place, the end of the thread, with nothing under the pointer.
            await page.mouse.move(2, 2);
            await expect.poll(() => page.evaluate(() => {
                for (const el of document.querySelectorAll('aparte-chat-viewport, .aparte-viewport-container')) el.scrollTop = el.scrollHeight;
                return window.realchat.bottom();
            })).toBeLessThan(2);
            await page.waitForTimeout(600); // what is far goes a moment later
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
    'a menu that opens as its reply leaves is gone with it': async (page, kit) => {
        // One exchange, all of it on the screen: in a longer thread, the messages above take their height as the last
        // one is scrolled to, and it moves away from under the pointer.
        await open(page, kit, { messages: 2 });
        // The thread is emptied so many frames after the menu says it is open: a library may still be about to draw its entrance.
        for (const frames of [0, 1, 2, 3]) {
            await lastReply(page).hover();
            await lastReply(page).evaluate((reply, wait) => {
                window.menuOpened = false;
                const leave = (left: number): void => { if (left) requestAnimationFrame(() => leave(left - 1)); else void window.realchat.load(0); };
                new MutationObserver((_, me) => {
                    if (!reply.querySelector('[aria-expanded="true"]')) return;
                    window.menuOpened = true;
                    me.disconnect();
                    leave(wait);
                }).observe(reply, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] });
            }, frames);
            await regenerate(page).click();
            await expect.poll(() => page.evaluate(() => window.menuOpened), `${frames} frames: the menu opened`).toBe(true);
            await expect(lastReply(page), `${frames} frames: the reply left`).toHaveCount(0);
            await expect(page.getByRole('menu'), 'its menu too').toHaveCount(0);
            await expectUsable(page);
            await page.evaluate(() => window.realchat.load(2));
        }
        expect(await page.evaluate(() => window.realchat.mountedRoles().stray.length)).toBe(0);
    },
    'a hint on its way when its reply leaves is never seen, and leaves nothing': async (page, kit) => {
        await open(page, kit);
        await lastReply(page).hover();
        // The pointer goes there by itself: `hover()` looks again at what is under it, once the reply has left.
        await expect.poll(() => regenerate(page).evaluate((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            const under = (button.getRootNode() as Document | ShadowRoot).elementFromPoint(x + width / 2, y + height / 2);
            return under !== null && button.contains(under);
        }), 'the button is where it is drawn').toBe(true);
        const { x, y, width, height } = (await regenerate(page).boundingBox())!;
        await page.evaluate(() => {
            // The thread is emptied in the very task that would show the hint, so a library draws both at once.
            const later = window.setTimeout.bind(window), seen = (window.hints = { met: 0, shown: [] as string[] });
            const look = (): void => {
                // The words themselves: a library may fade in a box inside the one that says what it is.
                for (const tip of document.querySelectorAll('[role=tooltip]')) if ((tip.querySelector(':not(:has(*))') ?? tip).checkVisibility({ opacityProperty: true, visibilityProperty: true })) seen.shown.push(tip.textContent!);
                requestAnimationFrame(look);
            };
            window.setTimeout = ((act: (...a: unknown[]) => void, ms?: number, ...rest: unknown[]) => later(!ms || !/^(mouse|pointer)/.test(window.event?.type ?? '') ? act : () => {
                if (!seen.met++) { void window.realchat.load(0); look(); }
                act(...rest);
            }, ms, ...rest)) as typeof window.setTimeout;
        });
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.waitForTimeout(1200); // longer than any hint waits
        const { met, shown } = await page.evaluate(() => window.hints!);
        test.info().annotations.push({ type: 'hint', description: `${met} timers of the pointer` });
        expect.soft(shown, 'never seen').toEqual([]);
        if (met) await expect(page.locator('[role=tooltip]'), 'and gone').toHaveCount(0);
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
        // Its button names the list once the list is there: read before, it names nothing yet.
        if (await picker(page).evaluate((e) => e.tagName !== 'SELECT')) await page.getByRole('listbox').waitFor();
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

// ─── A question, an approval ─────────────────────────────────────────────────

const DAYS = [{ value: 'mo', label: 'Monday' }, { value: 'tu', label: 'Tuesday' }, { value: 'we', label: 'Wednesday' }];
const CITY = { type: 'enum' as const, title: 'Which city?', header: 'City', allowOther: false, options: [{ value: 'li', label: 'Lille' }, { value: 'ly', label: 'Lyon', description: 'By train' }] };
const DAY = { type: 'enum' as const, title: 'Which days?', header: 'Days', multiple: true, allowOther: false, options: DAYS };
/** What a request says, without the elements it can carry: it goes to the page as data. */
type Asks = Pick<AparteElicitationRequest, 'kind' | 'message' | 'schema' | 'details' | 'options'> & { preview?: string };
const REQUESTS = {
    single: { message: 'Which browser do you use?', schema: { type: 'enum', options: [{ value: 'cr', label: 'Chromium', recommended: true }, { value: 'ff', label: 'Firefox', description: 'By Mozilla' }, { value: 'sf', label: 'Safari' }] } },
    several: { message: 'Which days suit you?', schema: { type: 'enum', multiple: true, options: DAYS } },
    chosen: { message: 'Which format?', schema: { type: 'enum', default: 'pdf', options: [{ value: 'pdf', label: 'PDF' }, { value: 'md', label: 'Markdown' }] } },
    yesNo: { message: 'Go on?', schema: { type: 'boolean' } },
    form: { message: 'Your trip', schema: { type: 'object', properties: { city: CITY, day: DAY } } },
    untitled: { message: 'About you', schema: { type: 'object', required: ['name', 'ok'], properties: { name: { type: 'string', title: 'Your name', header: 'Name' }, ok: { type: 'boolean', title: 'Do you agree?' }, note: { type: 'string', title: 'A note', header: 'Note', required: false } } } },
    line: { message: 'What is your name?', schema: { type: 'string' } },
    /** Two questions longer than the panel. */
    long: { message: 'Your year', schema: { type: 'object', properties: Object.fromEntries(['Months', 'Weeks'].map((header) => [header, { type: 'enum', title: `Which ${header.toLowerCase()}?`, header, multiple: true, allowOther: false, options: Array.from({ length: 14 }, (_, i) => ({ value: `${i + 1}`, label: `${header.slice(0, -1)} ${i + 1}` })) }])) } },
    text: { message: 'Tell us more', schema: { type: 'string', multiline: true, maxLength: 200 } },
    approval: {
        kind: 'approval', message: 'Allow delete_file?', details: '{\n  "path": "report-2026.md"\n}',
        options: [{ value: 'yes', label: 'Go on' }, { value: 'always', label: 'Go on, here', description: 'In this conversation' }, { value: 'no', label: 'Do not', tone: 'deny' }],
    },
} satisfies Record<string, Asks>;

const panel = (page: Page): Locator => page.locator('.aparte-elic-panel');
const option = (page: Page, name: string | RegExp): Locator => panel(page).getByRole('button', { name });
const answerField = (page: Page): Locator => panel(page).getByRole('textbox');

/** Puts a request to the person. `typing`: the focus stays where the person is writing. */
async function put(page: Page, asks: Asks, { typing = false }: { typing?: boolean } = {}): Promise<void> {
    await page.evaluate(([request, keep]) => {
        if (!keep) (document.activeElement as HTMLElement | null)?.blur();
        const asked: NonNullable<Window['asked']> = window.asked = { stop: new AbortController(), state: 'open' };
        const { core, chat } = window.realchat;
        core.requestUserInput({ ...request, target: chat, signal: asked.stop.signal })
            .then((answer) => { asked.answer = answer; }, () => { asked.answer = 'taken away'; })
            .finally(() => { asked.state = 'ended'; });
    }, [asks, typing] as const);
    await expect(panel(page)).toBeVisible();
    // Until then a click is not an answer, and some libraries' tabs let one through.
    await page.waitForFunction(() => [...document.querySelector('.aparte-elic-panel')!.children].every((part) => (part as HTMLElement).style.pointerEvents !== 'none'));
}
/** Nothing has answered it. */
async function expectOpen(page: Page, what: string): Promise<void> {
    await page.waitForTimeout(120);
    expect.soft(await page.evaluate(() => window.asked!.answer ?? window.asked!.state), what).toBe('open');
}
/** What it came to, and nothing of it is left. */
async function expectAnswer(page: Page, answer: unknown): Promise<void> {
    await expect.poll(() => page.evaluate(() => window.asked!.answer ?? window.asked!.state)).toEqual(answer);
    await expect(panel(page)).toHaveCount(0);
}
const accepted = (content: unknown): object => ({ action: 'accept', content });
/** An approval nobody was waiting for has the focus on its panel, where a space scrolls: Tab goes to its answers, past what is read. */
async function toTheAnswers(page: Page): Promise<void> {
    await expect(panel(page)).toBeFocused();
    const first = option(page, /^Go on$/);
    for (let i = 0; i < 4 && !await first.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
}
const DECLINED = { action: 'decline' };
/** The button that sends what is written: `null` while the panel has no use for it. */
const sending = (page: Page): Promise<boolean | null> => page.locator('aparte-composer-send').evaluate((send) => {
    const button = send.querySelector<HTMLButtonElement>('button, [role=button]');
    return button?.checkVisibility() ? !button.disabled && button.getAttribute('aria-disabled') !== 'true' : null;
});
const submit = (page: Page): Promise<void> => page.locator('aparte-composer-send').getByRole('button').first().click();
const isLanded = (page: Page): Promise<boolean> => page.evaluate(() => !!document.activeElement?.closest('[role=tabpanel]'));

const questions: Record<string, (page: Page, kit: Kit) => Promise<void>> = {
    'a question: its answers are named, and a click on one answers': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.single);
        await expect.soft(option(page, /^Chromium/), 'the focus is on the first answer').toBeFocused();
        await expect.soft(panel(page).getByRole('group', { name: 'Which browser do you use?' })).toHaveCount(1);
        await expect.soft(option(page, /^Chromium\W+Recommended$/), 'what is recommended says so').toHaveCount(1);
        await expect.soft(option(page, 'Firefox'), 'its second line is read after its name').toHaveAccessibleDescription('By Mozilla');
        await expect.soft(panel(page).getByRole('button', { name: 'Safari', exact: true }), 'its number is not in its name').toHaveAttribute('aria-keyshortcuts', '3');
        expect.soft(await sending(page), 'no button to send').toBeNull();
        await option(page, /^Firefox/).click();
        await expectAnswer(page, accepted('ff'));
        await expect.soft(composer(page), 'nobody was writing: a phone would open its keyboard').not.toBeFocused();
        await composer(page).click();
        await put(page, REQUESTS.single, { typing: true });
        await option(page, /^Firefox/).click();
        await expectAnswer(page, accepted('ff'));
        await expect.soft(composer(page), 'the focus goes back to what one was writing in').toBeFocused();
    },
    'a question: the keyboard answers it': async (page, kit) => {
        await open(page, kit);
        const at = async (name: RegExp): Promise<void> => { await expect(option(page, name)).toBeFocused(); };
        await put(page, REQUESTS.single);
        await at(/^Chromium/);
        await page.keyboard.press('3');
        await expectAnswer(page, accepted('sf'));
        await put(page, REQUESTS.single);
        await at(/^Chromium/);
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted('cr'));
        await put(page, REQUESTS.yesNo);
        await at(/^Yes/);
        await page.keyboard.press('Tab');
        await at(/^No/);
        await page.keyboard.press('Space');
        await expectAnswer(page, accepted(false));
        await put(page, REQUESTS.single);
        await at(/^Chromium/);
        await page.keyboard.press('Control+2');
        await page.keyboard.press('9');
        await expectOpen(page, 'neither Ctrl+2 nor 9 answers');
        await page.keyboard.press('Escape');
        await expectAnswer(page, DECLINED);
        await put(page, REQUESTS.single);
        await option(page, 'Skip').click();
        await expectAnswer(page, DECLINED);
    },
    'a question that comes while a message is typed takes none of its keys': async (page, kit) => {
        await open(page, kit);
        await composer(page).click();
        await page.keyboard.type('I have ');
        await put(page, REQUESTS.single, { typing: true });
        await expect(panel(page)).toBeFocused();
        await page.keyboard.press('2');
        await page.keyboard.press('Enter');
        await expectOpen(page, 'neither 2 nor Enter answers');
        await page.keyboard.press('Tab');
        await expect(option(page, /^Chromium/)).toBeFocused();
        await page.keyboard.press('2');
        await expectAnswer(page, accepted('ff'));
        await expect.soft(composer(page), 'the message is still there').toHaveText(/^I have/);
    },
    'a question: "Other…" takes a free answer': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.single);
        const other = option(page, /^Other/);
        await expect.soft(other).toHaveAttribute('aria-expanded', 'false');
        await other.click();
        const field = panel(page).getByRole('textbox', { name: 'Custom answer' });
        await expect(field).toBeFocused();
        await expect.soft(other).toHaveAttribute('aria-expanded', 'true');
        expect.soft(await sending(page), 'the button is back, with nothing to send').toBe(false);
        await page.keyboard.type('Lynx 2');
        await page.keyboard.press('Escape');
        await expectOpen(page, 'a number typed is text, and Escape in the field does not skip');
        expect.soft(await sending(page)).toBe(true);
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted('Lynx 2'));
    },
    'several answers: some ticked, one written': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.several);
        const box = (name: RegExp): Locator => panel(page).getByRole('checkbox', { name });
        await expect.soft(panel(page).getByRole('group', { name: 'Which days suit you?' })).toHaveCount(1);
        await expect(box(/^Monday/)).toBeFocused();
        expect.soft(await sending(page), 'nothing ticked').toBe(false);
        await page.keyboard.press('Space');
        await expect.soft(box(/^Monday/)).toBeChecked();
        await panel(page).getByText('Tuesday').click();
        await expect.soft(box(/^Tuesday/), 'its words tick it').toBeChecked();
        await panel(page).getByText('Other…').click();
        const field = panel(page).getByRole('textbox', { name: 'Custom answer' });
        await expect(field).toBeFocused();
        await page.keyboard.type('Sunday');
        await panel(page).getByText('Wednesday').click();
        await expect(box(/^Wednesday/)).toBeChecked();
        await expect.soft(field, 'another day ticked is not asking to write').not.toBeFocused();
        await box(/^Monday/).click();
        await box(/^Other/).click();
        await expect.soft(field).toBeHidden();
        await box(/^Other/).click();
        await expect.soft(field, 'what was written is kept').toHaveValue('Sunday');
        await submit(page);
        await expectAnswer(page, accepted(['tu', 'we', 'Sunday']));
    },
    'an answer already chosen: the arrows choose, and never leave the group': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.chosen);
        const radio = (name: RegExp): Locator => panel(page).getByRole('radio', { name });
        await expect.soft(panel(page).getByRole('radiogroup', { name: 'Which format?' })).toHaveCount(1);
        await expect(radio(/^PDF/)).toBeChecked();
        await expect(radio(/^PDF/)).toBeFocused();
        await page.keyboard.press('ArrowDown', { delay: 30 });
        await expect(radio(/^Markdown/)).toBeChecked();
        await page.keyboard.press('ArrowDown', { delay: 30 });
        await expect(radio(/^Other/)).toBeChecked();
        const field = panel(page).getByRole('textbox', { name: 'Custom answer' });
        await expect(field).toBeVisible();
        await page.waitForTimeout(120);
        await expect.soft(field, 'the arrow opens it, and does not enter it').not.toBeFocused();
        expect.soft(await sending(page), 'nothing written yet').toBe(false);
        await field.click();
        await page.keyboard.type('ODT');
        await expect.soft(radio(/^Other/)).toBeChecked();
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted('ODT'));
    },
    'a form: one question at a time, a tab for each': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.form);
        const tab = (name: RegExp): Locator => panel(page).getByRole('tab', { name });
        await expect(panel(page).getByRole('tab')).toHaveCount(2);
        await expect(tab(/^City/)).toHaveAttribute('aria-selected', 'true');
        await expect.soft(panel(page).getByRole('tabpanel'), 'the others are away').toHaveCount(1);
        expect.soft(await page.evaluate(() => [...document.querySelectorAll('.aparte-elic-panel [role=tab]')].every((t) => {
            const shown = document.getElementById(t.getAttribute('aria-controls') ?? '');
            return shown?.getAttribute('role') === 'tabpanel' && shown.getAttribute('aria-labelledby') === t.id;
        })), 'each tab says what it opens, and is said by it').toBe(true);
        await tab(/^City/).focus();
        await page.keyboard.press('ArrowRight');
        await expect(tab(/^Days/)).toHaveAttribute('aria-selected', 'true');
        await expect.soft(tab(/^Days/), 'an arrow stays among the tabs').toBeFocused();
        await page.keyboard.press('Home');
        await expect(tab(/^City/)).toHaveAttribute('aria-selected', 'true');
        await panel(page).getByText('Lyon').click();
        await expect(tab(/^City\W+Answered$/), 'answered, and it says so').toHaveCount(1);
        expect.soft(await sending(page), 'one answer out of two').toBe(false);
        await tab(/^Days/).click();
        await expect.poll(() => isLanded(page), 'a click goes on into the question').toBe(true);
        await page.keyboard.press('Space');
        await expect(panel(page).getByRole('checkbox', { name: 'Monday' })).toBeChecked();
        await expect.poll(() => sending(page)).toBe(true);
        await tab(/^City/).click();
        await expect.soft(panel(page).getByRole('radio', { name: /^Lyon/ }), 'the first answer is still there').toBeChecked();
        await submit(page);
        await expectAnswer(page, accepted({ city: 'ly', day: ['mo'] }));
    },
    'a form: a question with no short title, one that may stay empty': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.untitled);
        await expect(panel(page).getByRole('tab', { name: '2', exact: true }), 'its number stands for it').toHaveCount(1);
        await expect(panel(page).getByRole('textbox', { name: 'Your name' })).toBeFocused();
        await page.keyboard.type('Ada');
        await panel(page).getByRole('tab', { name: '2', exact: true }).click();
        await panel(page).getByText('Yes', { exact: true }).click();
        await expect.poll(() => sending(page)).toBe(true);
        await submit(page);
        await expectAnswer(page, accepted({ name: 'Ada', ok: true, note: '' }));
    },
    'a text: on one line, then on several': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.line);
        await expect(panel(page).getByRole('textbox', { name: 'What is your name?' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expectOpen(page, 'empty, Enter sends nothing');
        await page.keyboard.type('Ada');
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted('Ada'));
        await put(page, REQUESTS.text);
        await expect(answerField(page)).toBeFocused();
        await page.keyboard.type('one');
        await page.keyboard.press('Enter');
        await page.keyboard.type('two');
        await expect(answerField(page), 'there Enter is a new line').toHaveValue('one\ntwo');
        await expect.soft(answerField(page)).toHaveAttribute('maxlength', '200');
        await submit(page);
        await expectAnswer(page, accepted('one\ntwo'));
    },
    'an approval of three answers: read, then given by a click, a number or Escape': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.approval);
        await toTheAnswers(page);
        const read = panel(page).getByRole('group', { name: 'Arguments' });
        await expect.soft(read).toContainText('report-2026.md');
        await expect.soft(read, 'scrolled from the keyboard').toHaveAttribute('tabindex', '0');
        await expect.soft(option(page, 'Go on, here'), 'how far it goes is read with it').toHaveAccessibleDescription('In this conversation');
        expect.soft(await page.evaluate(() => document.getElementById(document.querySelector('.aparte-approval-options')!.getAttribute('aria-describedby')!)!.textContent))
            .toBe('Allow delete_file?');
        await page.keyboard.press('2');
        await expectAnswer(page, accepted({ option: 'always' }));
        await put(page, REQUESTS.approval);
        await expect(panel(page)).toBeFocused();
        await page.keyboard.press('Escape');
        await expectAnswer(page, accepted({ option: 'no' }));
        await put(page, REQUESTS.approval);
        await option(page, /^Go on$/).dblclick();
        await expectAnswer(page, accepted({ option: 'yes' }));
    },
    'what takes the focus is in sight: Enter presses nothing that cannot be seen': async (page, kit) => {
        await open(page, kit);
        const seen = async (what: Locator, why: string, ratio = 0.99): Promise<void> => { await expect.soft(what, why).toBeInViewport({ ratio }); };
        // A call and what it would do, longer than the panel.
        const line = (what: string, n: number): string => Array.from({ length: n }, (_, i) => `${what} ${i + 1}`).join('\n');
        await put(page, { ...REQUESTS.approval, details: line('argument', 30), preview: `<pre>${line('+ line', 30)}</pre>` });
        await expect(panel(page)).toBeFocused();
        await seen(panel(page).getByText('Allow delete_file?'), 'its question');
        await toTheAnswers(page);
        // Reached with Tab, the browser is the one that scrolls: Firefox leaves a button that shows but for three pixels.
        await seen(option(page, /^Go on$/), 'the answer Enter would give', 0.9);
        await seen(panel(page).getByText('Allow delete_file?'), 'and its question');
        await page.keyboard.press('Escape');
        await expectAnswer(page, accepted({ option: 'no' }));
        // The next question of a form begins at its beginning.
        await put(page, REQUESTS.long);
        await panel(page).getByText('Month 14').click();
        await panel(page).getByRole('tab', { name: /^Weeks/ }).click();
        await expect.poll(() => isLanded(page)).toBe(true);
        await seen(panel(page).locator('.aparte-elic-title', { hasText: 'Which weeks?' }), 'what is asked');
        await seen(panel(page).getByText('Week 1', { exact: true }).last(), 'its first answer, which has the focus');
        await page.evaluate(() => { window.asked!.stop.abort(); });
        await expect(panel(page)).toHaveCount(0);
        // Asked from a button far up the page, whose reader has to see what the key would press now.
        await page.evaluate(() => {
            document.body.insertAdjacentHTML('afterbegin', '<div id="above" style="height: 1500px"><button>Clean up</button></div>');
            document.querySelector<HTMLElement>('#above button')!.focus();
        });
        await put(page, REQUESTS.approval, { typing: true });
        await expect(option(page, /^Go on$/)).toBeFocused();
        await seen(option(page, /^Go on$/), 'the page goes to it');
        await page.keyboard.press('1');
        await expectAnswer(page, accepted({ option: 'yes' }));
        await page.evaluate(() => { document.querySelector('#above')!.remove(); });
    },
    'an approval answered by an instruction of two lines': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.approval);
        expect.soft(await sending(page), 'nothing to send yet').toBeNull();
        await answerField(page).click();
        await page.keyboard.type('Not this file,');
        await page.keyboard.press('Shift+Enter');
        await page.keyboard.type('the one beside it');
        await expect(answerField(page)).toHaveValue('Not this file,\nthe one beside it');
        expect.soft(await sending(page)).toBe(true);
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted({ instruction: 'Not this file,\nthe one beside it' }));
    },
    'an approval put aside answers nothing until it is back': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.approval);
        await option(page, 'Hide for now').click();
        const bar = option(page, 'Waiting for your answer');
        await expect(bar).toBeFocused();
        await expect.soft(bar).toHaveAttribute('aria-expanded', 'false');
        await expect.soft(option(page, /^Go on$/)).toBeHidden();
        await page.keyboard.press('Escape');
        await page.keyboard.press('1');
        await expectOpen(page, 'neither Escape nor 1 answers what is out of sight');
        await page.keyboard.press('Enter');
        await expect(option(page, /^Go on$/)).toBeFocused();
        await page.keyboard.press('1');
        await expectAnswer(page, accepted({ option: 'yes' }));
    },
    'the language changes under a question': async (page, kit) => {
        await open(page, kit);
        await put(page, REQUESTS.single);
        await option(page, /^Other/).click();
        await expect(answerField(page)).toBeFocused();
        await page.keyboard.type('Ly');
        await page.evaluate(() => {
            const { config } = window.realchat;
            config.setLocale({ ...config.getLocale(), elicitationSkip: 'Passer', elicitationOther: 'Autre…', elicitationOtherLabel: 'Réponse libre' });
        });
        await expect(option(page, 'Passer')).toHaveCount(1);
        await expect.soft(option(page, /^Autre/)).toHaveCount(1);
        await expect.soft(panel(page).getByRole('textbox', { name: 'Réponse libre' })).toHaveValue('Ly');
        await page.keyboard.type('nx');
        await page.keyboard.press('Enter');
        await expectAnswer(page, accepted('Lynx'));
    },
    'a question taken away leaves nothing of itself': async (page, kit) => {
        await open(page, kit);
        const live = (): Promise<number> => page.evaluate(() => window.realchat.mountedRoles().live);
        const before = await settled(page, live);
        await put(page, REQUESTS.form);
        await page.evaluate(() => { window.asked!.stop.abort(); });
        await expectAnswer(page, 'taken away');
        await expect.poll(live, 'no role is kept').toBe(before);
        await expectUsable(page);
    },
    'no serious axe violation on the panels, and nothing sticks out of them': async (page, kit) => {
        test.slow(); // seven scans
        await open(page, kit);
        for (const name of ['single', 'several', 'chosen', 'yesNo', 'form', 'line', 'approval'] as const) {
            await put(page, REQUESTS[name]);
            expect.soft(await gatedViolations(page), name).toEqual([]);
            expect.soft(await page.evaluate(() => {
                const root = document.querySelector('.aparte-elic-panel')!;
                const box = root.getBoundingClientRect();
                return [...root.querySelectorAll('button, input, textarea, [role=radio], [role=checkbox]')].map((e) => e.getBoundingClientRect())
                    .filter((r) => r.width > 1 && (r.right > box.right + 1 || r.left < box.left - 1)).length;
            }), `${name}: within the panel`).toBe(0);
            await page.evaluate(() => { window.asked!.stop.abort(); });
            await expect(panel(page)).toHaveCount(0);
        }
    },
    'in 320 px and in German, the title, the tabs and the corner do not touch': async (page, kit) => {
        await page.setViewportSize({ width: 320, height: 640 });
        await open(page, kit, { messages: 2 });
        await page.evaluate(() => {
            const { chat, column, config } = window.realchat;
            // Without its column of conversations nor its list of models, as an app folds them away on a phone.
            column.style.display = 'none';
            column.parentElement!.style.gridTemplate = 'minmax(0, 1fr) / minmax(0, 1fr)';
            chat.querySelector<HTMLElement>('aparte-model-selector')!.style.display = 'none';
            config.setLocale({ ...config.getLocale(), elicitationSkip: 'Überspringen', elicitationHide: 'Vorerst ausblenden', elicitationAnswered: 'Beantwortet' });
        });
        for (const message of ['Wohin soll die nächste gemeinsame Reise gehen?', '']) {
            await put(page, { message, schema: { type: 'object', properties: { a: { type: 'string', title: 'Reiseziel', header: 'Reiseziel' }, b: { type: 'string', title: 'Unterkunft', header: 'Unterkunft' } } } });
            const what = message ? 'under a title' : 'with no title';
            expect.soft(await page.evaluate((paged) => {
                const root = document.querySelector('.aparte-elic-panel')!;
                const box = (e: Element): DOMRect => e.getBoundingClientRect();
                const corner = [...root.querySelectorAll('.aparte-elic-dismiss button')].map(box);
                const tabs = [...root.querySelectorAll('[role=tab]')].map(box);
                const title = [...root.querySelectorAll('.aparte-elic-message')].map((e) => { const words = document.createRange(); words.selectNodeContents(e); return words.getBoundingClientRect(); });
                const touch = (a: DOMRect, b: DOMRect): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
                const edge = box(root);
                return {
                    touching: [...title, ...tabs].filter((t) => corner.some((c) => touch(t, c))).length,
                    cut: [...title, ...(paged ? [] : tabs), ...corner].filter((r) => r.left < edge.left - 0.5 || r.right > edge.right + 0.5).length,
                    seen: tabs.length,
                };
            }, limits().tabsArePaged), what).toEqual({ touching: 0, cut: 0, seen: 2 });
            await page.evaluate(() => { window.asked!.stop.abort(); });
            await expect(panel(page)).toHaveCount(0);
        }
    },
};

// ─── The message box, the message, the thread ────────────────────────────────

const transcript = (page: Page): Locator => page.getByRole('log').first();
const down = (page: Page): Locator => page.getByRole('button', { name: 'Scroll to bottom' });
const inTheField = (page: Page): Promise<boolean> => page.evaluate(() => !!document.activeElement?.closest('aparte-composer-input'));
/** Puts the reader near the top, as a hand does. */
async function wheelUp(page: Page): Promise<void> {
    await transcript(page).hover();
    await expect.poll(async () => {
        for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -500);
        return page.evaluate(() => (document.querySelector('[role="log"]') as HTMLElement).scrollTop);
    }).toBeLessThan(5);
}
/** A message already there, `versions` times, on the last one. */
async function versions(page: Page, count: number): Promise<void> {
    await page.evaluate((n) => {
        const { viewport } = window.realchat;
        let last = viewport.getMessages().at(-1)!.id;
        for (let i = 2; i <= n; i++) last = viewport.addSiblingOf(last, { id: `${last}-v${i}`, role: 'assistant', content: `Version ${i}`, timestamp: 1, status: 'completed' })!;
    }, count);
    await expect(lastReply(page)).toContainText(`${count} / ${count}`);
}
const arrow = (page: Page, name: string): Locator => lastReply(page).getByRole('button', { name });

const places: Record<string, (page: Page, kit: Kit) => Promise<void>> = {
    'the buttons of the message box: named, off with it, pressed once from the keyboard': async (page, kit) => {
        await open(page, kit, { messages: 0 });
        await page.evaluate(() => {
            const send = window.realchat.chat.querySelector('aparte-composer-send')!;
            const action = Object.assign(document.createElement('aparte-composer-action'), { id: 'pin' });
            action.setAttribute('icon', '<svg viewBox="0 0 10 10" data-mine><path d="M1 1h8v8H1z"/></svg>');
            action.setAttribute('label', 'Pin');
            action.setAttribute('action-id', 'pin');
            const words = document.createElement('aparte-composer-action');
            words.setAttribute('icon', 'nobody-has-this-one');
            words.setAttribute('label', 'In words');
            send.before(document.createElement('aparte-composer-add-attachment'), action, words);
            window.outside = [];
            document.addEventListener('aparte-action-click', (e) => window.outside!.push(e.detail.actionId));
        });
        const pin = page.getByRole('button', { name: 'Pin', exact: true });
        await expect(page.getByRole('button', { name: 'Attach file' })).toBeVisible();
        await expect(pin.locator('svg[data-mine]'), 'the app\'s own drawing').toBeVisible();
        await expect(page.getByRole('button', { name: 'In words' })).toHaveText('In words');
        await pin.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        expect(await page.evaluate(() => window.outside)).toEqual(['pin', 'pin']);
        // Another label: the same button, under the same finger.
        await page.evaluate(() => document.getElementById('pin')!.setAttribute('label', 'Unpin'));
        await expect(page.getByRole('button', { name: 'Unpin' })).toBeFocused();
        await page.evaluate(() => window.realchat.chat.querySelector('aparte-composer')!.setAttribute('disabled', ''));
        await expect(page.getByRole('button', { name: 'Unpin' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Attach file' })).toBeDisabled();
    },
    'a Stop of its own comes with the reply, and gives the keyboard back to the message': async (page, kit) => {
        await open(page, kit, { query: 'slow', messages: 0 });
        await page.evaluate(() => window.realchat.chat.querySelector('aparte-composer-send')!.before(document.createElement('aparte-composer-cancel')));
        const own = page.locator('aparte-composer-cancel').getByRole('button', { name: 'Stop' });
        await expect(own).toHaveCount(0);
        await composer(page).click();
        await page.keyboard.type('Hello');
        await page.keyboard.press('Enter');
        await expect(own).toBeVisible();
        // By the keyboard, as somebody without a mouse: a script's focus is not theirs in every browser.
        const on = (): Promise<boolean> => page.evaluate(() => !!document.activeElement?.closest('aparte-composer-cancel'));
        for (let i = 0; i < 9 && !await on(); i++) await page.keyboard.press('Tab');
        await expect.poll(on, 'Stop is on the way of Tab').toBe(true);
        await page.keyboard.press('Enter');
        await expect(own).toHaveCount(0);
        await expect.poll(() => inTheField(page)).toBe(true);
    },
    'the arrows of the versions: the last one goes off under the keyboard, and the focus stays in the message': async (page, kit) => {
        await open(page, kit, { messages: 4 });
        await versions(page, 3);
        await expect(arrow(page, 'Next reply')).toBeDisabled();
        for (const [on, left] of [['2 / 3', 'Previous reply'], ['1 / 3', 'Next reply']] as const) {
            await arrow(page, 'Previous reply').focus();
            await page.keyboard.press('Enter');
            await expect(lastReply(page)).toContainText(on);
            await expect(arrow(page, left), 'the way on, or back when there is nothing further').toBeFocused();
        }
        await expect(arrow(page, 'Previous reply')).toBeDisabled();
    },
    'in a chat read from right to left, an arrow of the versions turns, and not its place': async (page, kit) => {
        await open(page, kit, { messages: 4 });
        await versions(page, 3);
        await page.evaluate(() => window.realchat.config.extendLocale({ direction: 'rtl' }));
        const [prev, next] = [arrow(page, 'Previous reply'), arrow(page, 'Next reply')];
        await expect(prev).toBeVisible();
        const [a, b] = [(await prev.boundingBox())!, (await next.boundingBox())!];
        expect(a.x, 'the one before is on the right').toBeGreaterThan(b.x);
        expect(await prev.locator('svg').first().evaluate((el) => {
            let turned = 1;
            for (let at: Element | null = el; at; at = at.parentElement) if (getComputedStyle(at).scale.startsWith('-1')) turned *= -1;
            return turned;
        })).toBe(-1);
    },
    'the button that scrolls down: there when the reader is up, gone at the bottom with the focus in the thread': async (page, kit) => {
        await open(page, kit);
        await expect(down(page), 'nothing below: nobody can reach it').toHaveCount(0);
        await wheelUp(page);
        await expect(down(page)).toBeVisible();
        await down(page).focus();
        await page.keyboard.press('Enter');
        await expect.poll(() => page.evaluate(() => window.realchat.bottom())).toBeLessThan(50);
        await expect(down(page)).toHaveCount(0);
        await expect(transcript(page)).toBeFocused();
    },
    'a reply is written under a reader who is up: the button shows, and the thread stays still': async (page, kit) => {
        // Long enough for the slowest machine to go up, come to rest, and still see it written.
        await open(page, kit, { query: 'slow=6' });
        await sendMessage(page, 'Go on');
        await expect(page.locator('aparte-chat-bubble').last()).toContainText('Hello');
        await wheelUp(page);
        await expect(down(page)).toBeVisible();
        const { moved, written } = await page.evaluate(async () => {
            const thread = document.querySelector('[role="log"]') as HTMLElement;
            const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
            // Sending glides to the end of the thread, and Firefox lets that glide finish its last pixels under the wheel.
            for (let at = -1; at !== thread.scrollTop;) { at = thread.scrollTop; await wait(250); }
            const at = thread.scrollTop, words = thread.textContent!.length;
            await wait(900);
            return { moved: Math.abs(thread.scrollTop - at), written: thread.textContent!.length - words };
        });
        expect(written, 'the reply went on meanwhile').toBeGreaterThan(0);
        expect(moved).toBeLessThan(2);
        await down(page).click();
        await expect.poll(() => page.evaluate(() => window.realchat.bottom())).toBeLessThan(50);
    },
    'a message that waits: its two buttons are named by it, and the next one has the focus once it goes': async (page, kit) => {
        await open(page, kit, { query: 'slow', messages: 0 });
        await page.evaluate(() => window.realchat.config.setQueueWhileStreaming(true));
        await sendMessage(page, 'Start');
        for (const words of ['first', 'second']) {
            await composer(page).click();
            await page.keyboard.type(words);
            await page.keyboard.press('Enter');
        }
        const line = (words: string): Locator => page.getByRole('toolbar', { name: words, exact: true });
        await expect(line('second')).toBeVisible();
        await line('first').getByRole('button', { name: 'Remove' }).focus();
        await page.keyboard.press('Enter');
        await expect(line('first')).toHaveCount(0);
        await expect(line('second').getByRole('button', { name: 'Remove' })).toBeFocused();
        await line('second').getByRole('button', { name: 'Edit' }).focus();
        await page.keyboard.press('Enter');
        await expect(line('second')).toHaveCount(0);
        await expect(composer(page)).toHaveText('second');
        await expect.poll(() => inTheField(page)).toBe(true);
    },
    'suggestions: a long one wraps in the row, the keyboard sends one, and they are told anew in place': async (page, kit) => {
        await open(page, kit, { messages: 0 });
        await page.evaluate(() => {
            const row = document.createElement('aparte-suggestions') as HTMLElement & { suggestions: unknown[] };
            row.id = 'starters';
            window.realchat.chat.querySelector('aparte-composer')!.prepend(row);
            row.suggestions = ['One', { label: 'Two', prompt: 'The second one, at length' }, 'A very long one that says a great deal. '.repeat(8)];
        });
        const row = page.locator('#starters');
        const long = (await row.getByRole('button').nth(2).boundingBox())!, box = (await row.boundingBox())!;
        expect(long.x + long.width).toBeLessThanOrEqual(box.x + box.width + 1);
        expect(long.height, 'on several lines').toBeGreaterThan(40);
        const two = row.getByRole('button', { name: 'Two' });
        await two.focus();
        await page.evaluate(() => { (document.getElementById('starters') as HTMLElement & { suggestions: unknown[] }).suggestions = ['One', 'Two, again', 'Three']; });
        await expect(row.getByRole('button', { name: 'Two, again' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('aparte-chat-bubble[data-role="user"]').filter({ hasText: 'Two, again' })).toHaveCount(1);
    },
    'suggestions in an empty thread, where a welcome stands, are drawn and sent': async (page, kit) => {
        await open(page, kit, { messages: 0 });
        await page.evaluate(() => {
            const { viewport } = window.realchat;
            const welcome = document.createElement('div');
            const row = welcome.appendChild(document.createElement('aparte-suggestions')) as HTMLElement & { suggestions: unknown[] };
            row.id = 'starters';
            row.setAttribute('target', window.realchat.chat.id);
            (viewport.querySelector('.aparte-messages-wrapper') ?? viewport).prepend(welcome);
            row.suggestions = ['One', 'Two'];
        });
        const row = page.locator('#starters');
        await expect(row.getByRole('button', { name: 'Two' })).toBeVisible();
        await row.getByRole('button', { name: 'One' }).click();
        await expect(page.locator('aparte-chat-bubble[data-role="user"]').filter({ hasText: 'One' })).toHaveCount(1);
    },
    'the level of reasoning is a list of the kit: one is picked, and it goes with a model that has none': async (page, kit) => {
        await open(page, kit, { messages: 0 });
        await page.evaluate(() => {
            const { config, chat } = window.realchat;
            const options = [{ value: 'low', label: 'Low' }, { value: 'high', label: 'High' }];
            const models = [{ id: 'thinks', name: 'Thinks', reasoning: { options, default: 'low' } }, { id: 'plain', name: 'Plain' }];
            config.registerAIProvider({ id: 'levels', getMetadata: () => ({ id: 'levels', name: 'Levels' }), getModels: () => models, chat: async () => '' } as never);
            config.setModelConfig({ defaultProvider: 'levels', defaultModel: 'thinks' });
            chat.querySelector('aparte-composer-send')!.before(document.createElement('aparte-reasoning-selector'));
        });
        const levels = page.locator('aparte-reasoning-selector [data-aparte-part="trigger"]').first();
        // Its name is on what a reader hears, the control: `data-aparte-part` may be on a box around it.
        await expect(levels.locator('xpath=descendant-or-self::*[self::select or @role="combobox" or @aria-haspopup="listbox"]').first()).toHaveAccessibleName(/Reasoning/);
        if (await levels.evaluate((el) => el.tagName === 'SELECT')) await levels.selectOption({ label: 'High' });
        else {
            await levels.click();
            await page.getByRole('option', { name: 'High' }).click();
            await expect(levels).toContainText('High');
        }
        await expect.poll(() => page.evaluate(() => window.realchat.config.getModelConfig().reasoning)).toBe('high');
        await page.evaluate(() => window.realchat.config.setModelConfig({ defaultProvider: 'levels', defaultModel: 'plain' }));
        await expect(page.locator('aparte-reasoning-selector')).toBeHidden();
        expect(await page.evaluate(() => window.realchat.mountedRoles().stray.length)).toBe(0);
    },
    'regenerating from the keyboard leaves the focus in the chat': async (page, kit) => {
        await open(page, kit, { messages: 4 });
        await lastReply(page).hover();
        await lastReply(page).getByRole('button', { name: 'Retry', exact: true }).focus();
        await page.keyboard.press('Enter');
        await expect(lastReply(page), 'another answer took its place').toContainText('2 / 2');
        expect(await page.evaluate(() => window.realchat.chat.contains(document.activeElement))).toBe(true);
    },
};

// A finger's click comes after it is up, a moment of its own that no mouse leaves: several times, for it is a race.
test.describe('under a finger', () => {
    test.use({ hasTouch: true });
    for (const kit of KITS) test(`[${kit}] a tap on the tab of a question goes on into it`, async ({ page }) => {
        await open(page, kit);
        await put(page, { message: 'About you', schema: { type: 'object', properties: { a: { type: 'string', title: 'Your name', header: 'Name' }, b: { type: 'string', title: 'A note', header: 'Note' } } } });
        for (let i = 0; i < 8; i++) for (const [tab, field] of [['Note', 'A note'], ['Name', 'Your name']] as const) {
            await panel(page).getByRole('tab', { name: tab }).tap();
            await expect(panel(page).getByRole('textbox', { name: field }), `tap ${i + 1}`).toBeFocused({ timeout: 2000 });
        }
    });
});

for (const kit of KITS) {
    for (const [title, play] of Object.entries({ ...gestures, ...attacks, ...questions, ...places })) {
        test(`[${kit}] ${title}`, async ({ page }) => {
            await play(page, kit);
        });
    }
}

// ─── The app's own tree ──────────────────────────────────────────────────────

test('[app] the kit reads what the app provides above the chat', async ({ page }) => {
    test.skip(limits().drawsByClass, 'a kit of classes has no component to read it');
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
        const up = lastReply(page).getByRole('button', { name: 'Good reply' });
        const down = lastReply(page).getByRole('button', { name: 'Bad reply' });
        await lastReply(page).hover();
        await up.click();
        await expect.soft(up).toHaveAttribute('aria-pressed', 'true');
        await composer(page).click(); // neither hovered nor focused
        const ground = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
        await expect.soft.poll(async () => await ground(up) !== await ground(down), 'the two grounds differ').toBe(true);
    });
}
