/**
 * What a UI kit must do for core, played in a browser on the page `harness.ts` sets up. Every
 * assertion reads the page by accessible role and name, never by a kit's classes, so one list
 * judges the browser's elements, our classes and a kit of components alike.
 *
 * What runs inside `page.evaluate` is sent to the page as source: it sees `window.conformance`
 * and its arguments, none of this file's constants.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import type { Ask, Call, Conformance } from './harness';
import { limits } from './limits';

declare global {
    // Page globals the scenarios leave between two steps.
    interface Window {
        mine?: HTMLElement;
        entered?: boolean[];
        born?: number;
        copied?: boolean | null;
        escapes?: number;
        appClosed?: number;
        shadowChat?: HTMLElement;
        removed?: HTMLElement;
    }
}

const ACTIONS = [
    { id: 'copy', label: 'Copy', icon: 'copy' },
    { id: 'retry', label: 'Retry', icon: 'retry' },
    { id: 'up', label: 'Good answer', icon: 'thumbUp', pressed: false },
    { id: 'info', label: 'Details', icon: 'info' },
];
// `satisfies`, not annotations: `page.evaluate` unwraps the type of its argument, and the wide
// ones (with their DOM content) are too deep for it.
const ENTRIES = [
    { id: 'rename', label: 'Rename', icon: 'edit' },
    { id: 'pin', label: 'Pin', icon: 'pin', keepOpen: true },
    { id: 'off', label: 'Forbidden', disabled: true },
    { kind: 'separator' },
    { kind: 'group', label: 'File away', entries: [{ id: 'box', label: 'Archive', icon: 'archive' }] },
    {
        kind: 'sub', id: 'move', label: 'Move to', icon: 'folder',
        entries: [{ id: 'to-docs', label: 'Documents' }, { id: 'to-ops', label: 'Operations' }],
    },
    { id: 'delete', label: 'Delete', icon: 'trash', tone: 'danger' },
] satisfies Ask<'menu'>['entries'];
const GROUPS = [
    { id: 'g1', label: 'Home', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Bravo', description: 'the second' }] },
    { id: 'g2', label: 'Away', open: false, options: [{ value: 'c', label: 'Charlie' }, { value: 'd', label: 'Delta', disabled: true }] },
] satisfies Ask<'select'>['groups'];
const MENU = {
    label: 'Plan actions', trigger: { label: 'Open menu', icon: 'more' }, entries: ENTRIES, loadingLabel: 'Loading',
} satisfies Ask<'menu'>;
const DIALOG = {
    title: 'Settings', description: 'For this thread', closeLabel: 'Close this window',
    actions: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Save', tone: 'primary', emphasis: 'solid' }],
} satisfies Ask<'dialog'>;
const SEARCH = { placeholder: 'Find a model', empty: 'Nothing found' };

type RoleName = 'button' | 'actions' | 'menu' | 'dialog' | 'field' | 'choice' | 'select' | 'tabs';
export type Has = Record<RoleName, ReturnType<Conformance['has']>>;

/** How a scenario reads the page. */
export function tools(page: Page, engine: string, has: Has) {
    /** A soft check: a scenario says everything that is wrong, not only the first thing. */
    const ok = (cond: unknown, text: string): void => { expect.soft(!!cond, text).toBe(true); };
    /** Waits for something to be true in the page; `false` after `timeout`, long enough for WebKit on a busy machine. */
    const until = async <A>(fn: (arg: A) => unknown, arg?: A, timeout = 5000): Promise<boolean> => {
        try {
            await page.waitForFunction(fn as (a: unknown) => unknown, arg, { timeout, polling: 25 });
            return true;
        } catch { return false; }
    };
    /** A pause the scenario means: time for something that must NOT happen, or for a gesture to end. */
    const rest = (ms = 60): Promise<void> => page.waitForTimeout(ms);
    const calls = (who: string, cb?: Call['cb']): Promise<Call[]> =>
        page.evaluate(([w, c]) => window.conformance.calls(w, c), [who, cb] as const);
    const part = (): Promise<string> => page.evaluate(() => window.conformance.part());
    /** The focus comes to a part: as soon as what was open has left, however long that takes here. */
    const partIs = async (id: string): Promise<boolean> => {
        for (let i = 0; i < 40 && await part() !== id; i++) await rest(100);
        return await part() === id;
    };
    const left = () => page.evaluate(() => window.conformance.left());
    const box = (name: string): Locator => page.locator(`[data-box="${name}"]`);
    const roleMenu = (): Locator => page.getByRole('menu');
    const item = (text: string): Locator =>
        page.locator('[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio]').filter({ hasText: text }).first();
    const seen = async (locator: Locator, timeout = 5000): Promise<boolean> => {
        try { await locator.waitFor({ state: 'visible', timeout }); return true; } catch { return false; }
    };
    /** What has just opened is where it will stay: its entrance is over, however long the library makes it. */
    const still = (locator: Locator): Promise<void> => locator.first().evaluate(async (e) => {
        // Of its own tree: a document does not list what moves in a shadow root.
        const entering = (e.getRootNode() as Document | ShadowRoot).getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.contains(e)
            && a.effect!.getComputedTiming().iterations !== Infinity);
        await Promise.race([Promise.allSettled(entering.map((a) => a.finished)), new Promise((done) => { setTimeout(done, 1500); })]);
    });
    // Longer than a component's exit on a machine that draws without a graphics card.
    const gone = async (locator: Locator, timeout = 4000): Promise<boolean> => {
        try { await locator.waitFor({ state: 'hidden', timeout }); return true; } catch { return false; }
    };

    // A `select` is the browser's or a kit's: the two are driven differently.
    const trigger = (name: string): Locator => box(name).locator('[data-aparte-part="trigger"]').first();
    const isNativeSelect = (name: string): Promise<boolean> =>
        trigger(name).evaluate((e) => e.tagName === 'SELECT').catch(() => false);
    const options = (): Locator => page.locator('[role=option], aparte-option').filter({ visible: true });
    const pick = async (name: string, label: string): Promise<void> => {
        if (await isNativeSelect(name)) {
            const value = await trigger(name).evaluate(
                (e, l) => [...(e as HTMLSelectElement).options].find((o) => o.textContent?.includes(l))?.value ?? '', label);
            await trigger(name).selectOption(value);
            return;
        }
        await trigger(name).click();
        await options().filter({ hasText: label }).first().click();
    };
    /** What a `select` shows as chosen: its text, or that of the field a library writes it in. */
    const shown = (name: string): Promise<string> => trigger(name).evaluate((e) => {
        if (e instanceof HTMLSelectElement) return e.selectedOptions[0]?.textContent ?? '';
        const seen = (i: HTMLInputElement): string => i.value || i.placeholder;
        if (e instanceof HTMLInputElement) return seen(e);
        const inside = [...e.querySelectorAll('input')].filter((i) => i.type !== 'hidden' && !i.closest('[aria-hidden=true]') && (i.checkVisibility?.({ opacityProperty: true }) ?? true));
        return [...inside.map(seen), e.textContent].filter(Boolean).join(' ');
    });

    return { page, engine, has, ok, until, rest, calls, part, partIs, left, box, roleMenu, item, seen, still, gone, trigger, isNativeSelect, options, pick, shown };
}

export type Tools = ReturnType<typeof tools>;

export interface Scenario {
    title: string;
    play(t: Tools): Promise<void>;
}

export const scenarios: readonly Scenario[] = [
    {
        title: 'button: name, hint, shortcut, click, disabled',
        async play({ page, ok, calls, box, until }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'Send', icon: 'send', iconOnly: true, keys: '1' });
                c.mount('t', 'button', { label: 'Continue', description: 'resumes the reply' });
            });
            ok(await box('b').getByRole('button', { name: 'Send' }).count() === 1, 'an icon alone carries its name');
            ok(await until(() => window.conformance.box('b').querySelector('[aria-keyshortcuts="1"]')), 'the shortcut is announced');
            ok(/resumes the reply/.test(await box('t').innerText()), 'the second line shows');
            await expect.soft(box('t').getByRole('button', { name: 'Continue', exact: true }), 'and it is not in the name').toHaveAccessibleDescription('resumes the reply');
            await box('b').getByRole('button').click();
            ok((await calls('b', 'onAct')).length === 1, 'one click, one act');
            await page.evaluate(() => window.conformance.update<'button'>('b', { disabled: true, pressed: null, expanded: true }));
            ok(await until(() => {
                const b = window.conformance.box('b').querySelector<HTMLButtonElement>('button,[role=button]');
                return b && (b.disabled || b.getAttribute('aria-disabled') === 'true');
            }), 'disabled');
            await box('b').getByRole('button').click({ force: true, timeout: 500 }).catch(() => {});
            ok((await calls('b', 'onAct')).length === 1, 'disabled, it no longer acts');
            await page.evaluate(() => window.conformance.update<'button'>('b', { disabled: false, pressed: true, expanded: null }));
            ok(await until(() => window.conformance.box('b').querySelector('[aria-pressed="true"]')), 'pressed is announced');
        },
    },
    {
        title: 'button: the focus survives a change of meaning',
        async play({ page, ok, part, box, rest, until }) {
            await page.evaluate(() => { window.conformance.mount('b', 'button', { label: 'Stop', icon: 'stop', iconOnly: true }); });
            await box('b').getByRole('button').focus();
            await page.evaluate(() => window.conformance.update<'button'>('b', { label: 'Send', icon: 'send' }));
            ok(await until(() => window.conformance.box('b').querySelector('[aria-label="Send"]')
                || /Send/.test(window.conformance.box('b').textContent ?? '')), 'the name changed');
            await rest();
            ok(await part() !== 'BODY', 'the focus stayed on it');
        },
    },
    {
        title: 'actions: one tab stop, arrows, Home, End',
        async play({ page, ok, part, box, rest }) {
            await page.evaluate((items) => {
                const c = window.conformance;
                c.mount('r', 'actions', { label: 'Message actions', items });
                c.mount('after', 'button', { label: 'After' });
            }, ACTIONS);
            ok(await page.getByRole('toolbar', { name: 'Message actions' }).count() === 1, 'the row is named');
            for (const { label } of ACTIONS) {
                ok(await box('r').getByRole('button', { name: label }).count() === 1, `${label} is found by its name`);
            }
            await page.evaluate(() => window.conformance.handle('r').focus('copy'));
            await rest();
            ok(await part() === 'copy', 'focus asked on a part');
            await page.keyboard.press('ArrowRight'); await rest();
            ok(await part() === 'retry', 'right arrow');
            await page.keyboard.press('End'); await rest();
            ok(await part() === 'info', 'End');
            await page.keyboard.press('Home'); await rest();
            ok(await part() === 'copy', 'Home');
            await page.keyboard.press('ArrowRight'); await rest();
            await page.keyboard.press('Tab'); await rest();
            ok(await box('after').evaluate((b) => b.contains(document.activeElement)), 'Tab leaves the row at once');
            await page.keyboard.press('Shift+Tab'); await rest();
            ok(await part() === 'retry', 'and comes back where one was');
        },
    },
    {
        title: 'actions: arrows reach an action that has a menu, and go past it',
        async play({ page, ok, part, rest, roleMenu }) {
            await page.evaluate(() => {
                window.conformance.mount('r', 'actions', {
                    label: 'R',
                    items: [
                        { id: 'copy', label: 'Copy', icon: 'copy' },
                        { id: 'with', label: 'Retry with…', icon: 'retry', menu: { entries: [{ id: 'gpt', label: 'GPT' }], loadingLabel: 'Loading' } },
                        { id: 'info', label: 'Details', icon: 'info' },
                    ],
                });
            });
            await page.evaluate(() => window.conformance.handle('r').focus('copy'));
            await rest();
            for (const [key, expected] of [['ArrowRight', 'with'], ['ArrowRight', 'info'], ['ArrowLeft', 'with'], ['ArrowLeft', 'copy']] as const) {
                await page.keyboard.press(key); await rest();
                ok(await part() === expected, `${key} goes to '${expected}' (${await part()})`);
            }
            ok(await roleMenu().filter({ visible: true }).count() === 0, 'passing over it does not open its menu');
        },
    },
    {
        title: 'actions: toggle, disabled, removed item',
        async play({ page, ok, part, box, rest, until, calls }) {
            await page.evaluate((items) => {
                const c = window.conformance;
                c.mount('r', 'actions', {
                    label: 'R', items,
                    onAct(id) {
                        if (id !== 'up') return;
                        c.update<'actions'>('r', (a) => ({ items: a.items.map((i) => (i.id === 'up' ? { ...i, pressed: !i.pressed } : i)) }));
                    },
                });
            }, ACTIONS);
            await box('r').getByRole('button', { name: 'Good answer' }).click();
            ok(await until(() => window.conformance.box('r')
                .querySelector('[data-aparte-part="up"][aria-pressed="true"], [data-aparte-part="up"] [aria-pressed="true"]')), 'the toggle is pressed');
            await rest();
            ok(await part() === 'up', 'the focus is still on it');
            await box('r').getByRole('button', { name: 'Copy' }).click();
            ok((await calls('r', 'onAct')).map((l) => l.args[0]).join() === 'up,copy', 'each click, one act');
            await page.evaluate(() => window.conformance.handle('r').focus('retry'));
            await rest();
            await page.evaluate(() => window.conformance.update<'actions'>('r', (a) => ({ items: a.items.filter((i) => i.id !== 'retry') })));
            ok(await until(() => !window.conformance.box('r').querySelector('[data-aparte-part="retry"]')), 'a removed action goes away');
            await rest(100);
            ok(await part() !== 'BODY', `the focus did not fall (${await part()})`);
            await page.evaluate(() => window.conformance.handle('r').focus('copy'));
            await rest();
            await page.evaluate(() => window.conformance.update<'actions'>('r', (a) => ({ items: a.items.map((i) => (i.id === 'copy' ? { ...i, disabled: true } : i)) })));
            await rest(120);
            ok(await part() !== 'BODY', `disabled under the focus: it goes elsewhere (${await part()})`);
            await expect.soft(box('r').getByRole('button', { name: 'Copy' }), 'off, it says so').toBeDisabled();
        },
    },
    {
        title: 'update: nothing new, nothing told',
        async play({ page, ok, has, rest }) {
            const data = { items: ACTIONS, menu: MENU };
            await page.evaluate(({ items, menu }) => {
                const c = window.conformance;
                c.mount('r', 'actions', { label: 'R', items });
                c.mount('m', 'menu', menu);
                c.mount('f', 'field', { label: 'Title', value: 'x' });
            }, data);
            await rest(150);
            const before = await page.evaluate(() => ({ ...window.conformance.stats }));
            // The same asks as fresh objects, as a re-rendering app sends them.
            await page.evaluate((json) => {
                const c = window.conformance;
                for (let i = 0; i < 20; i++) {
                    const { items, menu } = JSON.parse(json) as { items: Parameters<typeof c.mount<'actions'>>[2]['items']; menu: Parameters<typeof c.mount<'menu'>>[2] };
                    c.update<'actions'>('r', { items });
                    c.update<'menu'>('m', menu);
                    c.update<'field'>('f', { label: 'Title' });
                }
            }, JSON.stringify(data));
            await rest(80);
            const after = await page.evaluate(() => ({ ...window.conformance.stats }));
            if (!Object.values(has).includes('component')) return;
            ok(after.updates === before.updates, `60 identical asks, ${after.updates - before.updates} updates`);
            await page.evaluate(() => window.conformance.update<'actions'>('r', { label: 'Other' }));
            await rest(100);
            const last = await page.evaluate(() => ({ ...window.conformance.stats }));
            ok(has.actions !== 'component' || last.updates === after.updates + 1, 'a real change makes one');
            ok(last.readies >= last.mounts && (has.actions !== 'component' || last.readies > before.readies),
                `ready is said after the mount and after each update (${last.readies} for ${last.mounts} + ${last.updates})`);
        },
    },
    {
        title: 'moving a box: no remount, the focus follows',
        async play({ page, ok, part, rest, box }) {
            await page.evaluate((items) => {
                const c = window.conformance;
                c.root.firstElementChild!.innerHTML = '<div id="x"></div><div id="y"></div>';
                c.mount('r', 'actions', { label: 'R', items }, { parent: document.querySelector('#x')!, owner: c.root });
            }, ACTIONS);
            await rest(100);
            const mounts = await page.evaluate(() => window.conformance.stats.mounts);
            await page.evaluate(() => { document.querySelector('#y')!.append(window.conformance.box('r')); });
            await rest(200);
            ok(await page.evaluate(() => window.conformance.stats.mounts) === mounts, 'not mounted again');
            await box('r').getByRole('button', { name: 'Copy' }).click();
            ok((await page.evaluate(() => window.conformance.calls('r', 'onAct').length)) === 1, 'it still answers');
            ok(await part() === 'copy', 'and holds the focus');
        },
    },
    {
        title: 'actions with a menu: loading, a pick told in the gesture, focus given back',
        async play({ page, ok, box, item, seen, gone, roleMenu, calls, part, rest, partIs }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('r', 'actions', {
                    label: 'R',
                    items: [
                        { id: 'copy', label: 'Copy', icon: 'copy' },
                        {
                            id: 'with', label: 'Retry with…', icon: 'retry',
                            menu: {
                                entries: null, loadingLabel: 'Loading the models',
                            },
                        },
                    ],
                });
            });
            await box('r').getByRole('button', { name: 'Retry with…' }).click();
            ok(await seen(roleMenu()), 'the menu opens');
            ok(await seen(page.getByText('Loading the models')), 'loading is said');
            // The entries arrive while the menu is open, as from a network.
            await page.evaluate(() => window.conformance.update<'actions'>('r', (a) => ({
                items: a.items.map((i) => (i.id === 'with'
                    ? { ...i, menu: { ...i.menu!, entries: [{ id: 'gpt', label: 'GPT' }, { id: 'claude', label: 'Claude' }] } }
                    : i)),
            })));
            ok(await seen(item('Claude')), 'the entries arrive with the menu open');
            await item('Claude').click();
            ok(await gone(roleMenu()), 'it closes');
            await rest(150);
            const act = (await calls('r.with', 'onAct'))[0];
            ok(act?.args[0] === 'claude', 'the pick is told');
            ok(act?.gesture, `in the gesture (${act?.gesture})`);
            ok(await partIs('with'), `the focus is given back (${await part()})`);
            ok((await calls('r', 'onAct')).length === 0, 'the row itself does not act');
            await box('r').getByRole('button', { name: 'Retry with…' }).click();
            await seen(item('GPT'));
            await page.keyboard.press('Escape');
            ok(await gone(roleMenu()), 'Escape closes');
            await rest(120);
            ok(await part() === 'with', `the focus comes back to the button (${await part()})`);
        },
    },
    {
        title: 'menu: keyboard, keep open, group, sub-menu, disabled entry',
        async play({ page, ok, box, item, seen, gone, roleMenu, calls, part, rest, partIs }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('m', 'menu', {
                    ...menu,
                    onAct(id) {
                        if (id !== 'pin') return;
                        c.update<'menu'>('m', (a) => ({ entries: a.entries!.map((e) => ('id' in e && e.id === 'pin' ? { ...e, label: 'Unpin' } : e)) }));
                    },
                });
            }, MENU);
            await page.evaluate(() => window.conformance.handle('m').focus('trigger'));
            await rest();
            ok(await part() === 'trigger', 'focus asked on the trigger');
            await page.keyboard.press('Enter');
            ok(await seen(roleMenu()), 'Enter opens');
            ok(await seen(page.getByText('File away')), 'the group has its title');
            ok(await page.getByRole('separator').count() >= 1, 'the separator is there');
            await rest(80);
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('Home'); await rest(40);
            await page.keyboard.press('ArrowDown'); await rest(40);
            ok(await part() === 'pin', `the arrows move on (${await part()})`);
            await page.keyboard.press('Enter');
            ok(await seen(item('Unpin')), 'an entry that keeps the menu open changes its label');
            ok(await roleMenu().first().isVisible(), 'the menu stayed');
            await item('Forbidden').click({ force: true, timeout: 500 }).catch(() => {});
            ok((await calls('m', 'onAct')).every((l) => l.args[0] !== 'off'), 'a disabled entry does not act');
            await item('Move to').click();
            ok(await seen(item('Operations')), 'the nested entries open');
            await item('Operations').click();
            await gone(roleMenu().first());
            await rest(150);
            const picks = (await calls('m', 'onAct')).map((l) => l.args[0]).join();
            ok(picks === 'pin,to-ops', `a nested pick is told (${picks})`);
            await box('m').getByRole('button', { name: 'Open menu' }).click();
            await seen(item('Delete'));
            await item('Delete').click();
            await rest(200);
            const last = (await calls('m', 'onAct')).at(-1);
            ok(last?.args[0] === 'delete' && last.gesture, `acts at once (${last?.args[0]}, ${last?.gesture})`);
            ok(await partIs('trigger'), `then the focus is given back (${await part()})`);
            const order = (await calls('m')).slice(-3).map((l) => l.cb).join();
            ok(order === 'onOpenChange,onAct,onClosed', `in that order (${order})`);
            const closings = (await calls('m', 'onOpenChange')).filter((l) => l.args[0] === false).length;
            ok((await calls('m', 'onClosed')).length === closings, 'closed is said once per closing');
        },
    },
    {
        title: 'menu then field: the act opens a field, which takes the focus with its text selected',
        async play({ page, ok, box, item, seen, rest, part }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('m', 'menu', {
                    ...menu,
                    onAct() { c.mount('f', 'field', { label: 'Title', value: 'Plan' }); c.handle('f').focus('input', true); },
                    onClosed() { c.update<'menu'>('m', { trigger: { label: 'Open again', icon: 'more' } }); },
                });
            }, MENU);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await item('Rename').click();
            await rest(450);
            ok(await part() === 'input', `the focus is in the field (${await part()})`);
            await page.keyboard.type('Fresh');
            ok(await box('f').getByRole('textbox').inputValue() === 'Fresh', 'typing replaces the text');
        },
    },
    {
        title: 'two menus: opening the second, the focus stays in it',
        async play({ page, ok, box, item, seen, gone, rest, roleMenu }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('a', 'menu', menu);
                c.mount('b', 'menu', {
                    label: 'Other', trigger: { label: 'Open the other', icon: 'more' }, loadingLabel: 'Loading',
                    entries: [{ id: 'only', label: 'Entry of the other' }, { id: 'two', label: 'Second' }],
                });
                // Far from the first one, whose open menu must not cover this button.
                c.box('b').style.cssText = 'position:fixed;top:20px;right:40px';
            }, MENU);
            await box('a').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            // A library with modal menus closes the first one only: a second click then opens.
            await box('b').getByRole('button', { includeHidden: true }).click({ force: true });
            if (!(await seen(item('Entry of the other'), 500))) await box('b').getByRole('button').click();
            ok(await seen(item('Entry of the other')), 'the second one is open');
            // The first one leaves in its own time, longer on a busy machine.
            await gone(item('Rename'));
            await rest(250);
            ok(await roleMenu().filter({ visible: true }).count() === 1, 'a single menu on the screen');
            ok(await item('Entry of the other').evaluate((e) => !!document.activeElement?.closest('[role=menu]')?.contains(e)), 'the focus is inside');
        },
    },
    {
        title: 'menu: opening refused, then controlled',
        async play({ page, ok, box, seen, gone, roleMenu, rest }) {
            await page.evaluate((menu) => { window.conformance.mount('m', 'menu', { ...menu, open: false }); }, MENU);
            await box('m').getByRole('button').click();
            await rest(200);
            ok(await roleMenu().filter({ visible: true }).count() === 0, 'refused: nothing opens');
            await page.evaluate(() => window.conformance.update<'menu'>('m', { open: true }));
            ok(await seen(roleMenu()), 'core opens it');
            await page.keyboard.press('Escape');
            await rest(200);
            ok(await roleMenu().filter({ visible: true }).count() === 1, 'closing refused: it stays');
            await page.evaluate(() => window.conformance.update<'menu'>('m', { open: false }));
            ok(await gone(roleMenu()), 'core closes it');
        },
    },
    {
        title: 'menu: right click, at a point',
        async play({ page, ok, item, seen, gone, roleMenu, part, rest, calls, partIs }) {
            await page.evaluate((entries) => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'The row' });
                c.mount('m', 'menu', { label: 'Plan actions', trigger: null, at: null, entries });
            }, ENTRIES);
            await page.evaluate(() => window.conformance.handle('b').focus());
            await rest();
            await page.evaluate(() => window.conformance.update<'menu'>('m', { at: { x: 300, y: 200 } }));
            ok(await seen(roleMenu()), 'it opens without a button');
            ok(await page.getByRole('menu', { name: 'Plan actions' }).count() === 1, 'and it is named all the same');
            const near = async (x: number, y: number, text: string): Promise<void> => {
                const r = await roleMenu().first().boundingBox();
                ok(r && Math.abs(r.x - x) < 60 && Math.abs(r.y - y) < 60, `${text} (${r && [Math.round(r.x), Math.round(r.y)]})`);
            };
            await near(300, 200, 'at the point asked');
            await page.evaluate(() => window.conformance.update<'menu'>('m', { at: { x: 500, y: 300 } }));
            await rest(150);
            await near(500, 300, 'another point moves it');
            await item('Rename').click();
            await gone(roleMenu());
            await rest(150);
            ok((await calls('m', 'onAct'))[0]?.args[0] === 'rename', 'the pick is told');
            ok(await partIs('root'), `the focus goes back where it came from (${await part()})`);
            await page.evaluate(() => window.conformance.update<'menu'>('m', { at: { x: 500, y: 300 } }));
            ok(await seen(roleMenu()), 'the same point opens it again');
            await page.keyboard.press('Escape');
            ok(await gone(roleMenu()), 'Escape closes it');
            await rest(120);
            ok(await part() === 'root', 'and gives the focus back');
        },
    },
    {
        title: 'dialog: name, focus, Escape, close button, content kept',
        async play({ page, ok, seen, gone, part, rest, until, calls, partIs }) {
            await page.evaluate((ask) => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'Open' });
                const content = document.createElement('div');
                content.innerHTML = '<input id="mine-input" aria-label="Inside">';
                window.mine = content;
                c.mount('d', 'dialog', { ...ask, open: false, content, onOpenChange: c.follow('d') });
            }, DIALOG);
            await page.evaluate(() => window.conformance.handle('b').focus());
            await rest();
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            ok(await seen(dialog), 'it opens, named by its title');
            await rest(150);
            ok(await dialog.evaluate((e) => (e.getAttribute('aria-describedby') ?? '').split(' ')
                .some((id) => document.getElementById(id)?.textContent?.includes('For this thread'))), 'its description is linked');
            ok(await dialog.evaluate((e) => e.contains(document.activeElement)), 'the focus is inside');
            await page.locator('#mine-input').fill('kept');
            await page.keyboard.press('Escape');
            ok(await gone(dialog), 'Escape closes');
            // Sooner than core's own rescue, a second after the request for a kit that never says it.
            await rest(400);
            ok((await calls('d', 'onClosed')).length === 1, 'that it has closed is said once it has left');
            ok(await partIs('root'), `the focus goes back to the opener (${await part()})`);
            ok(await page.evaluate(() => !window.mine!.isConnected), 'the content is given back, detached');
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            await seen(dialog);
            ok(await page.locator('#mine-input').inputValue() === 'kept', 'the value is kept');
            await dialog.getByRole('button', { name: 'Save' }).click();
            await rest();
            ok((await calls('d', 'onAct'))[0]?.args[0] === 'yes', 'an action is told');
            await dialog.getByRole('button', { name: 'Close this window' }).click();
            ok(await gone(dialog), 'the close button closes');
            ok(await until(() => document.activeElement !== document.body), 'the focus does not stay on the page');
            await rest(150);
            ok(await part() !== 'BODY', 'never on the page');
        },
    },
    {
        title: 'an exit longer than a second: a dialog gives the focus back, and the field a menu opened keeps it',
        async play({ page, ok, box, item, seen, gone, roleMenu, partIs, part, rest }) {
            await page.evaluate(({ ask, menu }) => {
                const c = window.conformance;
                // A theme that takes its time, or a page that draws slowly: the box is there well after it was closed.
                const slow = c.root.ownerDocument.createElement('style');
                slow.textContent = '[data-aparte-layer] :is([role=dialog], [role=dialog] *, [role=menu]) { animation-duration: 1500ms !important; transition-duration: 1500ms !important; }';
                c.root.append(slow);
                c.mount('b', 'button', { label: 'Open' });
                c.mount('d', 'dialog', { ...ask, open: false, onOpenChange: c.follow('d') });
                c.mount('m', 'menu', { ...menu, onAct() { c.mount('f', 'field', { label: 'Title', value: 'Plan' }); c.handle('f').focus('input', true); } });
                c.handle('b').focus();
                // Core ends an exit after a choice: on a page that draws slowly, that too comes late.
                Animation.prototype.finish = () => {};
            }, { ask: DIALOG, menu: MENU });
            await rest();
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            ok(await seen(dialog), 'it opens');
            await dialog.getByRole('button', { name: 'Close this window' }).click();
            ok(await gone(dialog), 'its button closes it');
            ok(await partIs('root'), `the focus goes back to the opener (${await part()})`);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await item('Rename').click();
            ok(await gone(roleMenu()), 'the menu leaves');
            await rest(200);
            ok(await part() === 'input', `the field the choice opened has the focus (${await part()})`);
        },
    },
    {
        title: 'dialog: closing refused, several times in a row',
        async play({ page, ok, seen, rest }) {
            await page.evaluate((ask) => { window.conformance.mount('d', 'dialog', { ...ask, open: true }); }, DIALOG);
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            await seen(dialog);
            await rest(100);
            for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await rest(80); }
            ok(await dialog.isVisible(), 'four refused Escapes: it is still there');
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { title: 'Another title' }));
            await rest(100);
            const again = page.getByRole('dialog', { name: 'Another title' });
            ok(await again.isVisible(), 'the title changes while open');
            for (let i = 0; i < 4; i++) {
                await page.keyboard.press('Tab');
                ok(await again.evaluate((el) => !document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)), 'Tab does not reach the page behind');
            }
        },
    },
    {
        title: 'dialog: its padding and a selection let go outside keep it open, a click beside it closes it',
        async play({ page, ok, seen, gone, rest }) {
            await page.evaluate((ask) => {
                const c = window.conformance;
                const content = document.createElement('div');
                content.innerHTML = '<input id="mine-input" aria-label="Inside" value="some words to select">';
                c.mount('d', 'dialog', { ...ask, open: true, content, onOpenChange: c.follow('d') });
            }, DIALOG);
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            await seen(dialog);
            await rest(300);
            const frame = (await dialog.boundingBox())!;
            // Not in the corner, which may be round.
            await page.mouse.click(frame.x + frame.width / 2, frame.y + frame.height - 4);
            await rest(250);
            ok(await dialog.isVisible(), 'a click in its own padding is not outside');
            const field = (await page.locator('#mine-input').boundingBox())!;
            await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
            await page.mouse.down();
            await page.mouse.move(12, frame.y + 20, { steps: 6 });
            await page.mouse.up();
            await rest(250);
            ok(await dialog.isVisible(), 'a selection begun in a field and let go outside keeps it');
            await page.mouse.click(12, 12);
            ok(await gone(dialog), 'a click beside it closes it');
        },
    },
    {
        title: 'question: an alert, answered in the gesture, focus given back',
        async play({ page, ok, seen, gone, rest, calls, part, partIs }) {
            await page.evaluate(() => { window.conformance.mount('b', 'button', { label: 'The row' }); });
            await page.evaluate(() => window.conformance.handle('b').focus());
            await rest();
            await page.evaluate(() => {
                window.conformance.mount('q', 'dialog', {
                    kind: 'alert', title: 'Delete Plan?', closeLabel: 'Cancel',
                    actions: [{ id: 'no', label: 'Cancel' }, { id: 'yes', label: 'Delete', tone: 'danger', emphasis: 'solid' }],
                });
            });
            const question = page.getByRole('alertdialog', { name: 'Delete Plan?' });
            ok(await seen(question), 'a named alert');
            await rest(150);
            ok(await part() === 'no', `the focus is on the safe answer, and on nothing else (${await part()})`);
            await question.getByRole('button', { name: 'Delete' }).click();
            ok(await gone(question), 'answering closes');
            await rest(200);
            const act = (await calls('q', 'onAct'))[0];
            ok(act?.args[0] === 'yes' && act.gesture, `the act is in the gesture (${act?.gesture})`);
            ok(await partIs('root'), `the focus is given back (${await part()})`);
            ok((await calls('q', 'onAct')).length === 1, 'once only');
        },
    },
    {
        title: 'dialog holding a menu, a list and a field: one level at a time',
        async play({ page, ok, box, seen, gone, item, roleMenu, rest, pick, calls, trigger, isNativeSelect, options }) {
            await page.evaluate(({ menu, ask, groups }) => {
                const c = window.conformance;
                const content = document.createElement('div');
                const inside = { parent: content, owner: c.root };
                c.mount('m', 'menu', menu, inside);
                c.mount('s', 'select', { label: 'Model', value: null, placeholder: 'Choose', groups, onValue(v) { c.update<'select'>('s', { value: v }); } }, inside);
                c.mount('f', 'field', { label: 'Title', value: '' }, inside);
                c.mount('d', 'dialog', { ...ask, open: true, content, onOpenChange: c.follow('d') });
            }, { menu: MENU, ask: DIALOG, groups: GROUPS });
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            ok(await seen(dialog), 'open');
            ok(await seen(box('m').getByRole('button')), 'the roles of the content are mounted');
            await rest(200);
            await box('m').getByRole('button').click();
            ok(await seen(item('Rename')), 'the menu opens');
            await page.keyboard.press('Escape');
            ok(await gone(roleMenu().first()), 'Escape closes the menu');
            await rest(150);
            ok(await dialog.isVisible(), 'but not the dialog');
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await item('Rename').click();
            await rest(200);
            ok((await calls('m', 'onAct'))[0]?.args[0] === 'rename', 'a pick can be clicked there (above the veil)');
            ok(await dialog.isVisible(), 'picking does not close the dialog');
            await pick('s', 'Bravo');
            await rest(150);
            ok((await calls('s', 'onValue'))[0]?.args[0] === 'b', 'the list picks there');
            ok(await dialog.isVisible(), 'and the dialog stays');
            if (!(await isNativeSelect('s'))) {
                await trigger('s').click();
                await seen(options().first());
                await page.keyboard.press('Escape');
                await rest(200);
                ok(await dialog.isVisible(), 'Escape on the list closes the list only');
            }
            await box('f').getByRole('textbox').click();
            await page.keyboard.type('abc');
            ok(await box('f').getByRole('textbox').inputValue() === 'abc', 'one can write there');
            await page.keyboard.press('Escape');
            await gone(dialog);
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            await seen(dialog);
            await seen(box('f').getByRole('textbox'));
            await rest(150);
            ok(await box('f').getByRole('textbox').inputValue() === 'abc', 'reopened, the typed text is still there');
            await page.evaluate(() => window.conformance.destroy('d'));
            await rest(200);
        },
    },
    {
        title: 'list inside a dialog: searching and choosing leaves the dialog open',
        async play({ page, ok, until, seen, rest, calls, trigger, isNativeSelect, options, pick, shown }) {
            await page.evaluate(({ ask, groups, search }) => {
                const c = window.conformance;
                const content = document.createElement('div');
                c.mount('s', 'select', {
                    label: 'Model', value: null, placeholder: 'Choose a model', search, groups,
                    onValue(v) { c.update<'select'>('s', { value: v }); },
                }, { parent: content, owner: c.root });
                c.mount('d', 'dialog', { ...ask, open: true, content, onOpenChange: c.follow('d') });
            }, { ask: DIALOG, groups: GROUPS, search: SEARCH });
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            ok(await seen(dialog), 'open');
            ok(await seen(trigger('s')), 'the list is mounted in it');
            await rest(200);
            if (await isNativeSelect('s')) {
                await pick('s', 'Bravo');
            } else {
                await trigger('s').click();
                ok(await seen(options().first()), 'the list opens');
                ok(await dialog.isVisible(), 'opening it leaves the dialog open');
                ok(await until(() => document.activeElement instanceof HTMLInputElement), 'the search has the focus');
                await page.keyboard.type('brav');
                await rest(200);
                ok(await dialog.isVisible(), 'searching leaves the dialog open');
                await options().filter({ hasText: 'Bravo' }).first().click();
            }
            await rest(300);
            ok(await dialog.isVisible(), 'choosing leaves the dialog open');
            ok((await calls('d', 'onOpenChange')).length === 0, 'the dialog was never asked to close');
            const values = (await calls('s', 'onValue')).map((l) => l.args[0]).join();
            ok(values === 'b', `the value is said once (${values})`);
            ok(/Bravo/.test(await shown('s')), 'and shown');
        },
    },
    {
        title: 'field: label, help, error, typing, Enter, Escape, leaving',
        async play({ page, ok, box, calls, rest, until, part }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('f', 'field', { label: 'Thread title', help: 'Short', placeholder: 'Untitled', value: 'abc', maxLength: 20 });
                c.mount('b', 'button', { label: 'After' });
            });
            const field = box('f').getByRole('textbox', { name: 'Thread title' });
            ok(await field.count() === 1, 'linked to its label');
            await field.click();
            await page.keyboard.press('End');
            await page.keyboard.type('de');
            ok((await calls('f', 'onValue')).at(-1)?.args[0] === 'abcde', 'every keystroke is told');
            await page.evaluate(() => window.conformance.update<'field'>('f', { error: 'Already taken' }));
            ok(await until(() => {
                const e = window.conformance.box('f').querySelector('input');
                return e?.getAttribute('aria-invalid') === 'true' && (e.getAttribute('aria-describedby') ?? '').split(' ')
                    .some((id) => document.getElementById(id)?.textContent?.includes('Already taken'));
            }), 'the error is announced and linked');
            await rest();
            ok(await part() === 'input', 'the focus stays');
            ok(await field.inputValue() === 'abcde', 'the typed text stays, without being said back');
            await page.keyboard.press('ArrowLeft');
            await page.keyboard.press('ArrowLeft');
            await page.evaluate(() => window.conformance.update<'field'>('f', { help: 'Very short' }));
            await rest(80);
            await page.keyboard.type('X');
            ok(await field.inputValue() === 'abcXde', `the caret did not move (${await field.inputValue()})`);
            await page.keyboard.press('Enter');
            await page.keyboard.press('Escape');
            await rest();
            ok((await calls('f', 'onEnter')).length === 1, 'Enter');
            ok((await calls('f', 'onEscape')).length === 1, 'Escape');
            await page.evaluate(() => window.conformance.update<'field'>('f', { value: 'pushed' }));
            ok(await until(() => window.conformance.box('f').querySelector('input')!.value === 'pushed'), 'a pushed value arrives');
            await page.keyboard.press('Tab');
            await rest();
            ok((await calls('f', 'onLeave')).length === 1, 'leaving is told');
            await page.evaluate(() => { window.conformance.mount('m', 'field', { label: 'Reason', multiline: true, value: '' }); });
            await rest(100);
            // Some libraries keep a second one, hidden, to measure the text.
            ok(await box('m').locator('textarea:not([aria-hidden=true])').count() === 1, 'several lines');
        },
    },
    {
        title: 'field of several lines: Enter writes one, Ctrl with Enter answers',
        async play({ page, ok, box, calls, rest }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('m', 'field', { label: 'Reason', multiline: true, value: '', onValue(v) { c.update<'field'>('m', { value: v }); } });
                c.mount('q', 'field', { label: 'Quiet', multiline: true, value: '', onEnter: null });
            });
            await rest(100);
            const field = box('m').getByRole('textbox');
            await field.click();
            await page.keyboard.type('one');
            await page.keyboard.press('Enter');
            await page.keyboard.type('two');
            await rest();
            ok(await field.inputValue() === 'one\ntwo', `Enter writes a line (${JSON.stringify(await field.inputValue())})`);
            ok((await calls('m', 'onEnter')).length === 0, 'and answers nothing');
            await page.keyboard.press('Control+Enter');
            await rest();
            ok((await calls('m', 'onEnter')).length === 1, 'Ctrl with Enter answers, once');
            ok(await field.inputValue() === 'one\ntwo', 'and writes nothing');
            await box('q').getByRole('textbox').click();
            await page.keyboard.press('Control+Enter');
            await rest();
            ok((await calls('q', 'onEnter')).length === 0, 'nobody listens: nobody is told');
        },
    },
    {
        title: 'field: composed input (IME)',
        async play({ page, ok, box, calls, rest, engine }) {
            await page.evaluate(() => { window.conformance.mount('f', 'field', { label: 'Title', value: '' }); });
            const field = box('f').getByRole('textbox');
            await field.click();
            if (engine === 'chromium') {
                const cdp = await page.context().newCDPSession(page);
                await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
                await page.evaluate(() => window.conformance.update<'field'>('f', { help: 'meanwhile' }));
                await rest();
                await cdp.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
                await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }).catch(() => {});
                await rest();
                ok((await calls('f', 'onEnter')).length === 0, 'the Enter that confirms a word is not Enter');
                await cdp.send('Input.insertText', { text: '日本' });
                await rest(120);
                ok(await field.inputValue() === '日本', `the composed word is whole (${await field.inputValue()})`);
                ok((await calls('f', 'onValue')).at(-1)?.args[0] === '日本', 'and it is told');
            } else {
                // No protocol to compose with: the events a composition sends, by hand.
                await field.evaluate((e) => {
                    e.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, 'にほ');
                    e.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
                    e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
                });
                ok((await calls('f', 'onEnter')).length === 0, 'the Enter that confirms a word is not Enter');
                await page.evaluate(() => window.conformance.update<'field'>('f', { help: 'meanwhile' }));
                await rest(80);
                ok(await field.inputValue() === 'にほ', 'an update does not break the word');
                await field.evaluate((e) => {
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, '日本');
                    e.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
                    e.dispatchEvent(new InputEvent('input', { bubbles: true }));
                });
                await rest(120);
                ok((await calls('f', 'onValue')).at(-1)?.args[0] === '日本', 'the whole word is told');
            }
            await page.keyboard.press('Enter');
            await rest();
            ok((await calls('f', 'onEnter')).length === 1, 'then Enter is Enter');
        },
    },
    {
        title: 'choice: one, several, error, refused',
        async play({ page, ok, box, calls, rest, until, part }) {
            await page.evaluate(() => {
                const c = window.conformance;
                const options = [{ value: 'a', label: 'Plane', description: 'fast' }, { value: 't', label: 'Train' }, { value: 'v', label: 'Bike', disabled: true }];
                c.mount('u', 'choice', { label: 'How?', options, value: [], onValue(v) { c.update<'choice'>('u', { value: v }); } });
                c.mount('n', 'choice', { label: 'Which ones?', multiple: true, options, value: ['a'], onValue(v) { c.update<'choice'>('n', { value: v }); } });
                c.mount('x', 'choice', { label: 'Refused', options, value: ['a'] });
            });
            ok(await box('u').getByRole('radio', { name: /Plane/ }).count() === 1, 'named radios');
            ok(await page.getByRole('radiogroup', { name: 'How?' }).count() === 1, 'the group is named');
            const told = async (name: string): Promise<string> => ((await calls(name, 'onValue')).at(-1)?.args[0] as string[] | undefined)?.slice().sort().join() ?? '';
            // Where the box is, on what is drawn over it: a library may hide the browser's own.
            await box('u').getByRole('radio', { name: /Train/ }).click({ force: true });
            await rest();
            ok(await told('u') === 't', 'the choice is told');
            ok(await box('u').getByRole('radio', { name: /Train/ }).isChecked(), 'and shown');
            await box('n').getByRole('checkbox', { name: /Train/ }).click({ force: true });
            await rest();
            ok(await told('n') === 'a,t', 'several');
            await box('n').getByRole('checkbox', { name: /Plane/ }).click({ force: true });
            await rest();
            ok(await told('n') === 't', 'and some taken back');
            await box('x').getByRole('radio', { name: /Train/ }).click({ force: true });
            await rest(120);
            ok(await box('x').getByRole('radio', { name: /Plane/ }).isChecked(), 'refused: the old one stays');
            await page.evaluate(() => window.conformance.update<'choice'>('u', { error: 'You must choose' }));
            ok(await until(() => /You must choose/.test(window.conformance.box('u').textContent ?? '')), 'the error shows');
            await page.evaluate(() => window.conformance.handle('u').focus('t'));
            await rest();
            ok(await part() === 't', 'each choice can be found');
        },
    },
    {
        title: 'choice: the whole line of an answer takes it, once',
        async play({ page, ok, box, calls, rest }) {
            await page.evaluate(() => {
                const c = window.conformance;
                const options = [
                    { value: 'slow', label: 'Slow', badge: 'Advised', description: 'One walk, long meals' },
                    { value: 'full', label: 'Full days', description: 'Boats, museums, the lot' },
                    { value: 'sea', label: 'By sea', description: 'Not in winter', disabled: true },
                ];
                for (const [id, multiple] of [['one', false], ['many', true]] as const) {
                    c.mount(id, 'choice', { label: 'What sort of weekend?', options, multiple, value: [], onValue(v) { c.update<'choice'>(id, { value: v }); } });
                }
            });
            // Two widths: answers that follow one another as words do share a line in one, and not in the other.
            for (const width of [420, 640]) for (const id of ['one', 'many']) {
                await page.evaluate(([name, px]) => { window.conformance.box(name).style.width = `${px}px`; }, [id, width] as const);
                const line = box(id).getByText('One walk, long meals');
                const { x } = (await box(id).boundingBox())!;
                const second = (await line.boundingBox())!;
                // Between the control and the first letter, wherever a library puts the two.
                const gap = await page.evaluate((name) => {
                    const at = window.conformance.box(name), walk = document.createTreeWalker(at, NodeFilter.SHOW_TEXT), range = document.createRange();
                    while (walk.nextNode() && !/Slow/.test(walk.currentNode.textContent ?? ''));
                    range.selectNodeContents(walk.currentNode);
                    const words = range.getBoundingClientRect(), control = at.querySelector('input, [role=radio], [role=checkbox]')!.getBoundingClientRect();
                    return { x: (control.right + words.left) / 2, y: words.top + words.height / 2 };
                }, id);
                for (const [where, press] of [
                    ['its words', () => box(id).getByText('Slow', { exact: false }).first().click()],
                    ['its badge', () => box(id).getByText('Advised').click()],
                    ['its second line', () => line.click()],
                    ['the space before its words', () => page.mouse.click(gap.x, gap.y)],
                    ['the end of its line', () => page.mouse.click(x + width - 12, second.y + second.height / 2)],
                ] as const) {
                    await page.evaluate((name) => window.conformance.update<'choice'>(name, { value: [] }), id);
                    await rest(60);
                    const before = (await calls(id, 'onValue')).length;
                    await press();
                    await rest(80);
                    const said = (await calls(id, 'onValue')).slice(before).map((l) => l.args[0]);
                    ok(JSON.stringify(said) === '[["slow"]]', `${id}: a press on ${where} takes the answer, once, at ${width}px (${JSON.stringify(said)})`);
                }
                const before = (await calls(id, 'onValue')).length;
                await box(id).getByText('Not in winter').click({ force: true });
                await rest(80);
                ok((await calls(id, 'onValue')).length === before, `${id}: the second line of one that is off does nothing`);
            }
        },
    },
    {
        title: 'panel: badge, key, full width, free Enter, answered tab',
        async play({ page, ok, box, rest }) {
            await page.evaluate(() => {
                const c = window.conformance;
                window.entered = [];
                document.addEventListener('keydown', (e) => { if (e.key === 'Enter') window.entered!.push(e.defaultPrevented); });
                const narrow = document.createElement('div');
                narrow.style.width = '260px';
                c.root.append(narrow);
                c.mount('b', 'button', { label: 'Lille', badge: 'Suggested', keys: '1', shape: 'block' });
                c.mount('d', 'button', { label: 'A really long answer, which does not fit on a single line in a box this narrow', shape: 'block', keys: '2' });
                narrow.append(c.box('d'));
                c.mount('c', 'choice', { label: 'Where?', options: [{ value: 'a', label: 'Lyon', badge: 'Suggested' }, { value: 'z', label: 'Metz' }], value: [] });
                c.mount('f', 'field', { label: 'Free', onEnter: null });
                c.mount('g', 'field', { label: 'Taken', onEnter() {} });
                c.mount('t', 'tabs', {
                    label: 'Steps', value: '1',
                    items: [{ id: '1', label: 'One', tabId: 'ka', panelId: 'kpa', done: false }, { id: '2', label: 'Two', tabId: 'kb', panelId: 'kpb', done: false }],
                });
            });
            await rest(120);
            ok(await box('b').getByText('Suggested').isVisible(), 'the badge of a button shows');
            ok(await box('c').getByText('Suggested').isVisible(), 'and that of a choice');
            ok(await box('b').getByRole('button', { name: /^Lille\s+Suggested$/ }).count() === 1, 'the badge is in the name, the key is not');
            ok(await box('c').getByRole('radio', { name: /Lyon\s+Suggested/ }).count() === 1, 'the same for a choice');
            ok(await box('d').evaluate((b) => {
                const e = b.querySelector('button,[role=button]')!;
                const r = e.getBoundingClientRect();
                return e.scrollWidth <= e.clientWidth + 1 && r.height > 34 && Math.abs(r.width - b.getBoundingClientRect().width) < 2;
            }), 'full width: a long answer wraps');
            await box('f').getByRole('textbox').click();
            await page.keyboard.press('Enter');
            await rest();
            await box('g').getByRole('textbox').click();
            await page.keyboard.press('Enter');
            await rest();
            const entered = await page.evaluate(() => window.entered!.join());
            ok(entered === 'false,true', `Enter is free when nobody listens, taken otherwise (${entered})`);
            const second = box('t').getByRole('tab').nth(1);
            const before = await second.innerHTML();
            await page.evaluate(() => window.conformance.update<'tabs'>('t', {
                items: [{ id: '1', label: 'One', tabId: 'ka', panelId: 'kpa', done: false }, { id: '2', label: 'Two', tabId: 'kb', panelId: 'kpb', done: true }],
            }));
            await rest(120);
            ok(await second.innerHTML() !== before, 'an answered tab stands out');
        },
    },
    {
        title: 'list: open, search, choose, folded group',
        async play({ page, ok, until, calls, rest, trigger, isNativeSelect, options, pick, shown, seen, gone, part, has }) {
            await page.evaluate(({ groups, search }) => {
                const c = window.conformance;
                c.mount('s', 'select', {
                    label: 'Model', value: null, placeholder: 'Choose a model', search, groups,
                    onValue(v) { c.update<'select'>('s', { value: v }); },
                });
            }, { groups: GROUPS, search: SEARCH });
            await rest(100);
            ok(/Choose a model/.test(await shown('s')), 'the placeholder while nothing is chosen');
            ok(await trigger('s').evaluate((e) => (e.getAttribute('aria-label') ?? '')
                + ((e as HTMLSelectElement).labels?.[0]?.textContent ?? '')
                + (e.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join('')
                // Or the field inside, when that is what takes the focus.
                + (e.querySelector('[role=combobox]')?.getAttribute('aria-label') ?? '')
                + (e.textContent ?? '')).then((name) => name.includes('Model')), 'it is named by its label');
            await page.evaluate(() => window.conformance.handle('s').focus('trigger'));
            await rest();
            ok(await part() === 'trigger', 'the trigger can be found');
            if (await isNativeSelect('s')) {
                await pick('s', 'Bravo');
            } else {
                await trigger('s').click();
                ok(await seen(options().first()), 'the list opens');
                ok((await calls('s', 'onOpenChange')).at(-1)?.args[0] === true, 'the opening is told');
                ok(await until(() => document.activeElement instanceof HTMLInputElement), 'the search has the focus');
                await page.keyboard.type('brav');
                await rest(200);
                const names = (await options().allInnerTexts()).join('|').replace(/\s+/g, ' ');
                ok(/Bravo/.test(names) && !/Alpha/.test(names), `the search filters (${names})`);
                ok(await page.locator('[placeholder="Find a model"]').or(page.getByText('Find a model', { exact: true })).count() > 0 || has.select !== 'component', 'the search placeholder is ours');
                await page.keyboard.press('Enter');
                await rest(150);
                if (!(await calls('s', 'onValue')).length) await options().filter({ hasText: 'Bravo' }).first().click();
                ok(await gone(options().first()), 'choosing closes');
            }
            await rest(120);
            const values = (await calls('s', 'onValue')).map((l) => l.args[0]).join();
            ok(values === 'b', `the choice is told once (${values})`);
            ok(await part() === 'trigger', `the focus is on the trigger (${await part()})`);
            ok((await calls('s', 'onGroupOpen')).some((l) => l.args[0] === 'g2') || await page.locator('aparte-optgroup').count() > 0, 'the folded group is asked for');
            ok(/Bravo/.test(await shown('s')), 'the choice reads');
            await page.evaluate(() => window.conformance.update<'select'>('s', { value: null }));
            await rest(100);
            ok(/Choose a model/.test(await shown('s')), 'back to nothing');
        },
    },
    {
        title: 'list: a value that is not in it reads as nothing chosen',
        async play({ page, ok, rest, shown }) {
            await page.evaluate(({ groups, search }) => {
                const c = window.conformance;
                c.mount('p', 'select', { label: 'Plain', value: 'retired', placeholder: 'Choose a model', groups });
                c.mount('s', 'select', { label: 'Searched', value: 'retired', placeholder: 'Choose a model', groups, search });
            }, { groups: GROUPS, search: SEARCH });
            await rest(100);
            for (const name of ['p', 's']) ok(/^\s*Choose a model/.test(await shown(name)), `${name}: the placeholder (${await shown(name)})`);
            await page.evaluate(() => window.conformance.update<'select'>('p', { value: 'b' }));
            await rest(100);
            ok(/Bravo/.test(await shown('p')), 'and what is in it, once chosen');
        },
    },
    {
        title: 'list: a reader hears its name, and what is chosen',
        async play({ page, ok, rest, box, seen }) {
            await page.evaluate(({ groups, search }) => {
                const c = window.conformance;
                c.mount('p', 'select', { label: 'Plain', value: 'b', placeholder: 'Choose a model', groups });
                c.mount('s', 'select', { label: 'Searched', value: 'b', placeholder: 'Choose a model', groups, search, hideLabel: true });
            }, { groups: GROUPS, search: SEARCH });
            await rest(100);
            for (const [id, label] of [['p', 'Plain'], ['s', 'Searched']] as const) {
                // A list, or a button that opens one and says the choice in its name.
                const list = box(id).getByRole('combobox', { name: label }).or(box(id).getByRole('button', { name: label }));
                ok(await seen(list.first()), `${label}: what takes the focus has its name`);
                /** Its value or its words, and what describes it, for a library that leaves its field empty. A label hides the words of a button. */
                const heard = () => list.first().evaluate((e) => {
                    const words = e.cloneNode(true) as HTMLElement;
                    for (const mute of words.querySelectorAll('[aria-hidden=true]')) mute.remove();
                    const described = (e.getAttribute('aria-describedby') ?? '').split(' ').map((one) => (one && document.getElementById(one)?.textContent) || '');
                    const own = e instanceof HTMLSelectElement ? e.selectedOptions[0]?.textContent
                        : e instanceof HTMLInputElement ? e.value || e.placeholder
                        : (e.getAttribute('role') ?? 'button') === 'button' && e.getAttribute('aria-label') || words.textContent;
                    return [own, ...described].join(' ').trim();
                });
                ok(/Bravo/.test(await heard()), `${label}: what is chosen is said ("${await heard()}")`);
                await page.evaluate((name) => window.conformance.update<'select'>(name, { value: null }), id);
                await rest(100);
                ok(/Choose a model/.test(await heard()), `${label}: and that nothing is ("${await heard()}")`);
            }
        },
    },
    {
        title: 'list: searching when something is already chosen',
        async play({ page, ok, until, calls, rest, trigger, isNativeSelect, options, seen, shown, gone }) {
            await page.evaluate(({ groups, search }) => {
                window.conformance.mount('s', 'select', { label: 'Model', value: 'a', search, groups });
            }, { groups: GROUPS, search: SEARCH });
            await rest(100);
            ok(/Alpha/.test(await shown('s')), 'the choice reads');
            // The browser's own list has no search.
            if (await isNativeSelect('s')) return;
            await trigger('s').click();
            ok(await seen(options().first()), 'the list opens');
            const names = async (): Promise<string> => (await options().allInnerTexts()).join('|').replace(/\s+/g, ' ');
            ok(/Alpha/.test(await names()) && /Bravo/.test(await names()), `whole: what is chosen is not a search (${await names()})`);
            ok(await until(() => document.activeElement instanceof HTMLInputElement), 'the search has the focus');
            await page.keyboard.type('brav');
            await rest(200);
            ok(/Bravo/.test(await names()) && !/Alpha/.test(await names()), `what is typed is the search, alone (${await names()})`);
            await page.keyboard.press('Escape');
            ok(await gone(options().first()), 'Escape closes');
            await rest(150);
            ok(/Alpha/.test(await shown('s')), `and the choice still reads (${await shown('s')})`);
            ok((await calls('s', 'onValue')).length === 0, 'nothing was chosen');
        },
    },
    {
        title: 'list: quiet draws no frame, soft does',
        async play({ page, ok, rest, box, trigger, seen }) {
            await page.evaluate((groups) => {
                const c = window.conformance;
                c.mount('q', 'select', { label: 'Quiet', value: 'a', groups, emphasis: 'quiet' });
                c.mount('s', 'select', { label: 'Soft', value: 'a', groups, emphasis: 'soft' });
            }, GROUPS);
            await seen(trigger('q'));
            await seen(trigger('s'));
            await rest(300);
            // On the trigger, or on a piece of the role around it: some libraries draw the frame beside.
            const framed = (name: string): Promise<boolean> => box(name).evaluate((role) => [...role.querySelectorAll('*')].some((e) => {
                if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
                const style = getComputedStyle(e);
                const clear = (color: string): boolean => color === 'transparent' || /(\/\s*0|rgba\([^)]*,\s*0)\)$/.test(color);
                const border = ['Top', 'Right', 'Bottom', 'Left'].some((side) =>
                    style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none'
                    && parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
                    && !clear(style.getPropertyValue(`border-${side.toLowerCase()}-color`)));
                // Tailwind writes a list of shadows of no colour where there is none.
                const shadows = style.boxShadow.match(/(?:rgba?|oklch|oklab|lab|lch|color)\([^)]*\)/g) ?? [];
                return border || shadows.some((color) => !clear(color));
            }));
            ok(!(await framed('q')), 'quiet: no visible frame');
            ok(await framed('s'), 'soft: a visible frame');
        },
    },
    {
        title: 'tabs: arrows, a refusal, tied to their panels',
        async play({ page, ok, box, calls, rest, part }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('t', 'tabs', {
                    label: 'Steps', value: '1',
                    items: [
                        { id: '1', label: 'One', tabId: 'ta1', panelId: 'pa1', done: true },
                        { id: '2', label: 'Two', tabId: 'ta2', panelId: 'pa2' },
                        { id: '3', label: 'Three', tabId: 'ta3', panelId: 'pa3' },
                    ],
                    onValue(v) { if (v !== '3') c.update<'tabs'>('t', { value: v }); },
                });
            });
            ok(await page.getByRole('tablist', { name: 'Steps' }).count() === 1, 'named');
            await rest();
            ok(await page.locator('#ta1[aria-controls="pa1"][role=tab]').count() === 1, 'tied to our panel');
            await page.evaluate(() => window.conformance.handle('t').focus('1'));
            await rest();
            await page.keyboard.press('ArrowRight');
            await rest(100);
            const two = box('t').getByRole('tab', { name: 'Two' });
            ok(await two.getAttribute('aria-selected') === 'true', 'the arrow changes');
            ok(await part() === '2', 'the focus follows');
            await box('t').getByRole('tab', { name: 'Three' }).click();
            await rest(120);
            ok((await calls('t', 'onValue')).at(-1)?.args[0] === '3', 'asked');
            ok(await two.getAttribute('aria-selected') === 'true', 'refused: it does not move');
        },
    },
    {
        title: 'tabs: one that is done says so',
        async play({ page, ok, box, rest }) {
            await page.evaluate(() => {
                window.conformance.mount('t', 'tabs', {
                    label: 'Steps', value: '2', doneLabel: 'Answered',
                    items: [{ id: '1', label: 'One', done: true }, { id: '2', label: 'Two' }],
                });
            });
            await rest(100);
            ok(await box('t').getByRole('tab', { name: /^One\W+Answered$/ }).count() === 1, 'its word is read after its name');
            ok(await box('t').getByRole('tab', { name: 'Two', exact: true }).count() === 1, 'the other says nothing of it');
        },
    },
    {
        title: 'an icon nobody has drawn: the words instead',
        async play({ page, ok, box, rest, item, seen }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'Copy', icon: 'nobody-drew-it', iconOnly: true });
                c.mount('r', 'actions', { label: 'Row', items: [{ id: 'x', label: 'Share', icon: 'nobody-drew-it', iconOnly: true }, { id: 'y', label: 'Close', icon: 'close', iconOnly: true }] });
                c.mount('m', 'menu', { label: 'Plan actions', trigger: { label: 'Open menu', icon: 'nobody-drew-it', iconOnly: true }, entries: [{ id: 'a', label: 'Rename', icon: 'nobody-drew-it' }] });
            });
            await rest(100);
            // Any case: a library may write its buttons in capitals.
            ok(/Copy/i.test(await box('b').innerText()), 'a button');
            ok(/Share/i.test(await box('r').innerText()), 'one of a row');
            ok(!/Close/i.test(await box('r').innerText()), 'and not the one that has its icon');
            ok(/Open menu/i.test(await box('m').innerText()), 'the button of a menu');
            await box('m').getByRole('button').click();
            ok(await seen(item('Rename')), 'whose entry reads');
        },
    },
    {
        title: 'texts: not one word of the kit',
        async play({ page, ok, seen, rest }) {
            await page.evaluate((ask) => { window.conformance.mount('d', 'dialog', { ...ask, open: true }); }, DIALOG);
            await seen(page.getByRole('dialog', { name: 'Settings' }));
            await rest(200);
            const names = await page.evaluate(() => [...document.querySelectorAll('body *')]
                .filter((e) => e.checkVisibility?.() && !e.closest('svg,script,style'))
                .flatMap((e) => [
                    e.getAttribute('aria-label'), e.getAttribute('title'),
                    ...[...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => (n as Text).data.trim()),
                ])
                .filter((text): text is string => !!text));
            const asked = ['Settings', 'For this thread', 'Close this window', 'Cancel', 'Save', 'Notifications', '×', '✕'];
            const odd = [...new Set(names.filter((n) => !asked.some((a) => n.includes(a))))];
            ok(odd.length === 0, `nothing but our texts (${odd.slice(0, 4).join(' ; ')})`);
        },
    },
    {
        title: '200 rows at once',
        async play({ page, ok, until }) {
            const ms = await page.evaluate((items) => {
                const start = performance.now();
                for (let i = 0; i < 200; i++) window.conformance.mount(`r${i}`, 'actions', { label: `R${i}`, items });
                return performance.now() - start;
            }, ACTIONS);
            const count = (n: number) => window.conformance.root.querySelectorAll('[data-aparte-part="info"]').length === n;
            ok(await until(count, 200, 15000), `all 200 are there (asked in ${Math.round(ms)} ms)`);
            await page.evaluate(() => { for (let i = 0; i < 200; i += 2) window.conformance.destroy(`r${i}`); });
            ok(await until(count, 100, 5000), 'one in two removed');
            ok(await page.evaluate(() => window.conformance.mountedRoles().live) === 100, 'core counts 100');
        },
    },
    {
        title: '1,000 rows near the screen: mount, scroll, come back',
        async play({ page, engine, ok, has, until, rest }) {
            await page.evaluate((items) => {
                const c = window.conformance;
                const scroller = c.root.firstElementChild as HTMLElement;
                scroller.className = 'aparte-viewport-container';
                scroller.style.cssText = 'display:block;height:500px;overflow:auto;padding:0';
                for (let i = 0; i < 1000; i++) {
                    const row = document.createElement('div');
                    row.style.cssText = 'min-height:80px';
                    row.textContent = `line ${i}`;
                    scroller.append(row);
                    c.mount(`r${i}`, 'actions', { label: `R${i}`, items }, { parent: row });
                }
            }, ACTIONS);
            ok(await until(() => window.conformance.box('r2').querySelector('[data-aparte-part="copy"]'), undefined, 5000), 'the visible ones are mounted');
            await rest(600);
            const count = () => page.evaluate(() => ({
                nodes: document.querySelectorAll('*').length,
                rows: window.conformance.root.querySelectorAll('[data-aparte-part="copy"]').length,
            }));
            const first = await count();
            if (has.actions !== 'component') { ok(first.rows === 1000, 'the browser draws them all'); return; }
            ok(first.rows < 60, `not the others (${first.rows} mounted out of 1000)`);
            const height = () => page.evaluate(() => window.conformance.root.firstElementChild!.scrollHeight);
            const before = await height();
            for (let y = 0; y <= 1; y += 0.25) {
                await page.evaluate((k) => { const s = window.conformance.root.firstElementChild!; s.scrollTop = k * s.scrollHeight; }, y);
                await rest(120);
            }
            ok(await until(() => window.conformance.box('r998').querySelector('[data-aparte-part="copy"]'), undefined, 4000), 'at the bottom, they mount');
            await page.evaluate(() => { window.conformance.root.firstElementChild!.scrollTop = 0; });
            // A hundred components leave: WebKit took 4.2 s for it on a CI machine where one question to the page took 0.4.
            ok(await until((max: number) => window.conformance.root.querySelectorAll('[data-aparte-part="copy"]').length <= max, first.rows + 4, engine === 'webkit' ? 15_000 : 4000), 'far away, they are taken down');
            await rest(500);
            const back = await count();
            ok(Math.abs(back.nodes - first.nodes) < 0.02 * first.nodes + 40, `as many nodes as at the start (${first.nodes} then ${back.nodes})`);
            ok(Math.abs(await height() - before) < 400, 'the reserved height holds');
            await page.evaluate(() => window.conformance.handle('r990').focus('retry'));
            await rest(400);
            ok(await page.evaluate(() => window.conformance.box('r990').contains(document.activeElement)), 'asking the focus of a far row mounts it');
        },
    },
    {
        title: 'chat inside a modal <dialog> of the browser',
        async play({ page, ok, box, item, seen, still, gone, roleMenu, rest, calls, pick }) {
            await page.evaluate(({ menu, ask, groups }) => {
                const c = window.conformance;
                const host = document.createElement('dialog');
                host.id = 'host';
                host.style.cssText = 'width:600px;height:400px';
                const chat = c.root.firstElementChild!;
                c.root.append(host);
                host.append(chat);
                host.showModal();
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('s', 'select', { label: 'Model', value: null, groups }, { parent: chat });
                c.mount('d', 'dialog', { ...ask, open: false, onOpenChange: c.follow('d') }, { parent: chat });
            }, { menu: MENU, ask: DIALOG, groups: GROUPS });
            const hostOpen = () => page.evaluate(() => document.querySelector<HTMLDialogElement>('#host')!.open);
            await box('m').getByRole('button').click();
            ok(await seen(item('Rename')), 'the menu opens');
            await item('Rename').click();
            await rest(200);
            ok((await calls('m', 'onAct')).length === 1, 'and can be clicked');
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await page.keyboard.press('Escape');
            await gone(roleMenu());
            await rest(100);
            ok(await hostOpen(), 'Escape closes the menu only');
            await pick('s', 'Alpha');
            await rest(150);
            ok((await calls('s', 'onValue'))[0]?.args[0] === 'a', 'the list can be clicked');
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            await seen(dialog);
            await still(dialog);
            await dialog.getByRole('button', { name: 'Save' }).click();
            await rest();
            ok((await calls('d', 'onAct')).length === 1, 'the dialog can be clicked');
            await page.keyboard.press('Escape');
            await gone(dialog);
            ok(await hostOpen(), 'Escape closes it only');
        },
    },
    {
        title: 'Escape at once, on a page that draws slowly, closes what has just come and nothing else',
        async play({ page, ok, box, seen, gone, roleMenu, trigger, isNativeSelect, options, until }) {
            await page.evaluate(({ menu, ask, groups }) => {
                const c = window.conformance;
                const host = document.createElement('dialog');
                host.id = 'host';
                host.style.cssText = 'width:600px;height:400px';
                const chat = c.root.firstElementChild!;
                c.root.append(host);
                host.append(chat);
                host.showModal();
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('s', 'select', { label: 'Model', value: null, groups }, { parent: chat });
                c.mount('d', 'dialog', { ...ask, open: false, onOpenChange: c.follow('d') }, { parent: chat });
                // Six pictures a second: a library that waits for one to take the focus has not got it yet.
                window.requestAnimationFrame = (draw) => window.setTimeout(() => draw(performance.now()), 160);
            }, { menu: MENU, ask: DIALOG, groups: GROUPS });
            const host = () => page.evaluate(() => document.querySelector<HTMLDialogElement>('#host')!.open);
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            for (const [what, open, shown] of [
                ['the menu', () => box('m').getByRole('button').click(), roleMenu()],
                ['the list', () => trigger('s').click(), options().first()],
                ['the dialog', () => page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true })), dialog],
            ] as const) {
                if (what === 'the list' && await isNativeSelect('s')) continue;
                await open();
                ok(await seen(shown), `${what} opens`);
                await page.keyboard.press('Escape');
                ok(await gone(shown), `${what} closes`);
                ok(await host(), `${what}: the dialog around it stays`);
                await page.evaluate(() => { const at = document.querySelector<HTMLDialogElement>('#host')!; if (!at.open) at.showModal(); });
                // Its exit too is drawn slowly.
                await until(() => !document.querySelector('[data-aparte-layer] :is([role=menu], [role=listbox], [role=dialog])'), undefined, 3000);
            }
        },
    },
    {
        title: 'transformed ancestor with hidden overflow',
        async play({ page, ok, box, item, seen, rest, calls, roleMenu, until }) {
            await page.evaluate(({ menu, ask }) => {
                const c = window.conformance;
                const chat = c.root.firstElementChild as HTMLElement;
                chat.style.cssText = 'transform:translate(300px,200px);overflow:hidden;width:220px;height:60px;contain:layout paint';
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('d', 'dialog', { ...ask, open: false }, { parent: chat });
            }, { menu: MENU, ask: DIALOG });
            await box('m').getByRole('button').click();
            ok(await seen(item('Delete')), 'open');
            await rest(150);
            const t = await box('m').getByRole('button', { includeHidden: true }).boundingBox();
            const m = await roleMenu().boundingBox();
            ok(t && m && Math.abs(m.x - t.x) < 260 && m.y > t.y - 330 && m.y < t.y + 60,
                `beside its button (${t && m && Math.round(m.x - t.x)}, ${t && m && Math.round(m.y - t.y)})`);
            if (limits().menuKeepsToTheClip) await roleMenu().evaluate((menu) => { menu.scrollTop = menu.scrollHeight; });
            // Waited for: a menu that is still opening may take no pointer yet.
            ok(await until(() => {
                const e = [...document.querySelectorAll('[role^=menuitem]')].find((one) => /Delete/.test(one.textContent ?? ''));
                if (!e) return false;
                const r = e.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return e === top || e.contains(top);
            }), 'the last entry is not cut off');
            await item('Delete').click();
            await rest(200);
            ok((await calls('m', 'onAct')).length === 1, 'and can be clicked');
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            await seen(dialog);
            await rest(300);
            const r = await dialog.boundingBox();
            ok(r && Math.abs(r.x + r.width / 2 - 500) < 60, `the dialog is centred on the page (${r && Math.round(r.x + r.width / 2)})`);
        },
    },
    {
        title: 'two chats: each its own',
        async play({ page, ok, box, calls, rest, part }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                for (const name of ['a', 'b']) {
                    const parent = document.createElement('div');
                    parent.setAttribute('data-aparte-chat', '');
                    c.root.append(parent);
                    c.ownKit(parent, c.kit);
                    c.mount(`f${name}`, 'field', { label: 'Title', value: '' }, { parent });
                    c.mount(`m${name}`, 'menu', menu, { parent });
                    c.mount(`t${name}`, 'choice', {
                        label: 'C', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }], value: [],
                        onValue(v) { c.update<'choice'>(`t${name}`, { value: v }); },
                    }, { parent });
                }
            }, MENU);
            await rest(150);
            const duplicate = await page.evaluate(() => {
                const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
                return ids.find((id, i) => ids.indexOf(id) !== i) ?? '';
            });
            ok(duplicate === '', `no id twice (${duplicate})`);
            await box('fb').getByText('Title').first().click({ force: true });
            await rest();
            await page.keyboard.type('z');
            await rest();
            ok((await calls('fb', 'onValue')).length === 1 && (await calls('fa', 'onValue')).length === 0, 'a label leads to its own field');
            await box('ta').getByRole('radio', { name: 'X' }).click({ force: true });
            await box('tb').getByRole('radio', { name: 'Y' }).click({ force: true });
            await rest(80);
            ok(await box('ta').getByRole('radio', { name: 'X' }).isChecked(), 'the radios do not mix');
            await box('mb').getByRole('button').click();
            await rest(150);
            await page.keyboard.press('Escape');
            // As soon as the menu has left, however long that takes here.
            const itsOwn = (): Promise<boolean> => box('mb').evaluate((e) => e.contains(document.activeElement));
            for (let i = 0; i < 40 && !await itsOwn(); i++) await rest(100);
            ok(await itsOwn(), `the focus goes back to the right one (${await part()})`);
        },
    },
    {
        title: 'right to left, theme',
        async play({ page, ok, box, part, rest, seen, still, roleMenu }) {
            await page.evaluate(({ items, menu }) => {
                const c = window.conformance;
                const chat = c.root.firstElementChild as HTMLElement;
                chat.dir = 'rtl';
                chat.lang = 'ar';
                chat.setAttribute('data-aparte-theme', 'dark');
                chat.classList.add('dark');
                c.mount('r', 'actions', { label: 'R', items }, { parent: chat });
                c.mount('m', 'menu', menu, { parent: chat });
            }, { items: ACTIONS, menu: MENU });
            await rest(100);
            await page.evaluate(() => window.conformance.handle('r').focus('copy'));
            await rest();
            await page.keyboard.press('ArrowLeft');
            await rest();
            ok(await part() === 'retry', `the left arrow moves on (${await part()})`);
            await box('m').getByRole('button').click();
            await seen(roleMenu());
            await still(roleMenu());
            ok(await roleMenu().evaluate((e) => getComputedStyle(e).direction === 'rtl'), 'the menu reads right to left');
            ok(await roleMenu().evaluate((e) => !!e.closest('.dark') && !!e.closest('[data-aparte-theme=dark]') && !!e.closest('[lang=ar]')),
                'and wears the theme and the language of the chat');
        },
    },
    {
        title: 'the page changes its reading direction',
        async play({ page, ok, part, rest }) {
            await page.evaluate((items) => { window.conformance.mount('r', 'actions', { label: 'R', items }); }, ACTIONS);
            await rest(100);
            await page.evaluate(() => { document.documentElement.dir = 'rtl'; window.conformance.update<'actions'>('r', { label: 'Row' }); });
            await rest(100);
            await page.evaluate(() => window.conformance.handle('r').focus('copy'));
            await rest();
            await page.keyboard.press('ArrowLeft');
            await rest();
            ok(await part() === 'retry', `the left arrow moves on (${await part()})`);
            await page.evaluate(() => { document.documentElement.dir = ''; });
        },
    },
    {
        title: 'in the dialog of another library, Escape is ours first',
        async play({ page, ok, box, item, seen, gone, rest, trigger, isNativeSelect, options }) {
            // What such a dialog does: Radix and Zag hear the key on the document, Mantine on the window,
            // all in the capture phase.
            await page.evaluate(({ menu, groups }) => {
                const c = window.conformance;
                const dialog = document.createElement('div');
                dialog.setAttribute('role', 'dialog');
                dialog.setAttribute('aria-label', 'The app');
                const chat = c.root.firstElementChild!;
                c.root.append(dialog);
                dialog.append(chat);
                window.appClosed = 0;
                for (const on of [document, window]) on.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') window.appClosed!++; }, true);
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('f', 'field', { label: 'Title', value: 'Plan' }, { parent: chat });
                c.mount('s', 'select', { label: 'Model', value: 'a', groups }, { parent: chat });
            }, { menu: MENU, groups: GROUPS });
            const closed = (): Promise<number> => page.evaluate(() => window.appClosed!);
            await box('f').getByRole('textbox').click();
            await page.keyboard.press('Escape');
            await rest(100);
            ok(await closed() === 0, 'a field');
            // What a library has open, it answers for: its own dialogs know its menus.
            if (await page.evaluate(() => window.conformance.has('menu') === 'component')) return;
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.keyboard.press('Escape');
            ok(await gone(item('Rename')), 'the menu closes');
            ok(await closed() === 0, 'and the dialog hears nothing of it');
            if (!(await isNativeSelect('s'))) {
                await trigger('s').click();
                await seen(options().first());
                await rest(100);
                await page.keyboard.press('Escape');
                await rest(100);
                ok(await closed() === 0, 'a list');
            }
            await page.evaluate((chat) => { window.conformance.mount('q', 'dialog', { kind: 'alert', title: 'Sure?', closeLabel: 'No', actions: [{ id: 'no', label: 'No' }] }, { parent: document.querySelector<HTMLElement>(chat)! }); }, '[aria-label="The app"] > *');
            await seen(page.getByRole('alertdialog', { name: 'Sure?' }));
            await rest(100);
            await page.keyboard.press('Escape');
            ok(await gone(page.getByRole('alertdialog', { name: 'Sure?' })), 'the question closes');
            ok(await closed() === 0, 'and the dialog hears nothing of it');
            await rest(100);
            await page.keyboard.press('Escape');
            ok(await closed() > 0, 'nothing of ours open: the key is the app’s');
        },
    },
    {
        title: 'a component that throws: at mount, at update, on click',
        async play({ page, ok, box, rest, until, calls }) {
            for (const when of ['mount', 'update', 'click'] as const) {
                await page.evaluate(({ moment, items }) => {
                    const c = window.conformance;
                    c.stage();
                    c.useKit(c.faulty(moment));
                    c.log.length = 0;
                    c.mount('bad', 'button', { label: 'Faulty' });
                    c.mount('ok', 'actions', { label: 'Neighbour', items });
                }, { moment: when, items: ACTIONS });
                await rest(200);
                if (when === 'update') {
                    await page.evaluate(() => window.conformance.handle('bad').focus());
                    await rest();
                    await page.evaluate(() => window.conformance.update<'button'>('bad', { label: 'Faulty two' }));
                }
                ok(await until(() => {
                    const b = window.conformance.box('bad').querySelector('button,[role=button]');
                    return b && /Faulty/.test(`${b.textContent}${b.getAttribute('aria-label')}`);
                }), `${when}: a button is there`);
                if (when === 'update') {
                    ok(await until(() => /Faulty two/.test(window.conformance.box('bad').textContent ?? '')), 'and it says the new value');
                    await rest(80);
                    ok(await page.evaluate(() => window.conformance.part()) !== 'BODY', 'the focus is not lost');
                }
                await box('bad').getByRole('button').click();
                await rest();
                ok((await calls('bad', 'onAct')).length === (when === 'click' ? 0 : 1), `${when}: it ${when === 'click' ? 'throws' : 'answers'}`);
                await box('ok').getByRole('button', { name: 'Copy' }).click();
                ok((await calls('ok', 'onAct')).length === 1, `${when}: the neighbour lives`);
                ok(await box('bad').getByRole('button').count() === 1, `${when}: a single button`);
            }
            await page.evaluate(() => { window.conformance.errors.length = 0; });
        },
    },
    {
        title: 'an error of the app in a callback: the kit has no part in it',
        async play({ page, ok, box, rest }) {
            await page.evaluate(() => {
                window.conformance.mount('b', 'button', { label: 'Act', onAct() { throw new Error('the app’s own fault'); } });
            });
            await box('b').getByRole('button').click();
            await rest(120);
            ok(await box('b').getByRole('button').count() === 1, 'the button is still there');
            await box('b').getByRole('button').click();
            await rest();
            ok((await page.evaluate(() => window.conformance.calls('b', 'onAct').length)) === 2, 'and still answers');
            await page.evaluate(() => { window.conformance.errors.length = 0; });
        },
    },
    {
        title: 'removing an open role',
        async play({ page, ok, box, seen, rest, left, item, isNativeSelect, trigger, part }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('keep', 'button', { label: 'Stays' });
                c.mount('m', 'menu', menu);
            }, MENU);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.evaluate(() => window.conformance.destroy('m'));
            await rest(400);
            let l = await left();
            ok(l.surfaces === 0 && !l.blocked && !l.locked, `menu: nothing is left (${JSON.stringify(l)})`);
            ok(await part() !== 'BODY', 'the focus is not on the page');
            await page.evaluate((ask) => { window.conformance.mount('d', 'dialog', { ...ask, open: true }); }, DIALOG);
            await seen(page.getByRole('dialog', { name: 'Settings' }));
            await rest(200);
            await page.evaluate(() => window.conformance.destroy('d'));
            await rest(500);
            l = await left();
            ok(l.surfaces === 0 && !l.blocked && !l.locked, `dialog: nothing is left (${JSON.stringify(l)})`);
            ok(await part() !== 'BODY', 'nor is the focus');
            await page.evaluate((groups) => { window.conformance.mount('s', 'select', { label: 'Model', value: null, groups }); }, GROUPS);
            await rest(100);
            if (!(await isNativeSelect('s'))) { await trigger('s').click(); await rest(200); }
            await page.evaluate(() => window.conformance.destroy('s'));
            await rest(400);
            l = await left();
            ok(l.surfaces === 0 && !l.blocked, `list: nothing is left (${JSON.stringify(l)})`);
            await box('keep').getByRole('button').click();
            ok((await page.evaluate(() => window.conformance.calls('keep', 'onAct').length)) === 1, 'the page can be clicked');
        },
    },
    {
        title: 'the owner leaves the page',
        async play({ page, ok, box, seen, rest, left, item }) {
            await page.evaluate(({ menu, items }) => {
                const c = window.conformance;
                const owner = document.createElement('section');
                c.root.firstElementChild!.append(owner);
                window.removed = owner;
                c.mount('m', 'menu', menu, { parent: owner, owner });
                c.mount('r', 'actions', { label: 'R', items }, { parent: owner, owner });
            }, { menu: MENU, items: ACTIONS });
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.evaluate(() => window.removed!.remove());
            await rest(500);
            const l = await left();
            ok(l.surfaces === 0 && !l.blocked && l.roles === 0, `with no call, everything is gone (${JSON.stringify(l)})`);
            await page.evaluate(() => {
                window.conformance.root.firstElementChild!.append(window.removed!);
                window.conformance.update<'actions'>('r', { label: 'Returned' });
            });
            await rest(200);
            ok(await box('r').getByRole('button', { name: 'Copy' }).count() === 1, 'it comes back, its roles too');
        },
    },
    {
        title: 'changing the kit while running',
        async play({ page, ok, has, box, rest, until, part }) {
            await page.evaluate(({ items, ask }) => {
                const c = window.conformance;
                c.mount('r', 'actions', { label: 'R', items });
                c.mount('d', 'dialog', { ...ask, open: true, onOpenChange: c.follow('d') });
            }, { items: ACTIONS, ask: DIALOG });
            await rest(200);
            await page.evaluate(() => window.conformance.useKit(null));
            await rest(200);
            ok(await box('r').getByRole('button', { name: 'Copy', includeHidden: true }).count() === 1, 'native: a single row');
            ok(await box('r').locator('.aparte-n-btn').count() > 0, 'and it is the native one');
            ok(await page.getByRole('dialog', { name: 'Settings' }).count() === 1, 'the open dialog stays open');
            await page.evaluate(() => window.conformance.useKit());
            await rest(300);
            ok(await page.getByRole('dialog', { name: 'Settings' }).count() === 1, 'and when the kit comes back');
            await page.evaluate(() => { window.conformance.useKit(null); window.conformance.destroy('d'); window.conformance.handle('r').focus('retry'); });
            await rest();
            await page.evaluate(() => window.conformance.useKit());
            ok(await until(() => window.conformance.box('r').querySelectorAll('[data-aparte-part="copy"]').length === 1), 'the kit comes back: a single row');
            ok((await box('r').locator('.aparte-n-btn').count() === 0) === (has.actions !== 'native'), 'and it is its own');
            await rest(200);
            ok(await part() === 'retry', `the focus stayed on the same action (${await part()})`);
        },
    },
    {
        title: 'what floats is not in the chat for its shortcuts',
        async play({ page, ok, box, item, seen, rest, trigger, isNativeSelect }) {
            await page.evaluate(({ menu, groups }) => {
                const c = window.conformance;
                const chat = c.root.firstElementChild!;
                chat.innerHTML = '<aparte-composer type-to-focus="page"><div class="aparte-composer-row"><aparte-composer-input></aparte-composer-input></div></aparte-composer>';
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('s', 'select', { label: 'Model', value: null, search: { placeholder: 'Search', empty: 'Nothing' }, groups }, { parent: chat });
            }, { menu: MENU, groups: GROUPS });
            const outsideComposer = () => page.evaluate(() => !document.activeElement?.closest('aparte-composer'));
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.keyboard.press('s');
            await rest(100);
            ok(await outsideComposer(), 'a letter in a menu does not go to the message box');
            await page.keyboard.press('Escape');
            await rest(200);
            if (await isNativeSelect('s')) return;
            await trigger('s').click();
            await rest(200);
            await page.keyboard.type('al');
            await rest(100);
            ok(await outsideComposer(), 'nor in the search of a list');
        },
    },
    {
        title: 'typing 40 ms after a pick that opens a field',
        async play({ page, engine, ok, box, item, seen, rest, until }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('m', 'menu', { ...menu, onAct() { c.mount('f', 'field', { label: 'Title', value: 'Plan' }); c.handle('f').focus('input', true); } });
            }, MENU);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(150);
            await item('Rename').click();
            // The point of the scenario: a fixed delay, shorter than any exit a kit would time itself.
            // Playwright's WebKit draws on the processor, and a field alone takes it more than that on a busy machine: there,
            // from the moment the field has the focus. What the menu does as it leaves is still to come.
            if (engine === 'webkit') await until(() => document.activeElement?.matches('input, textarea'));
            else await rest(40);
            await page.keyboard.type('Fresh', { delay: 15 });
            await rest(400);
            const value = await box('f').getByRole('textbox').inputValue();
            ok(value === 'Fresh', `nothing lost (${value})`);
        },
    },
    {
        title: 'copy in the gesture, from a menu and from a question',
        async play({ page, ok, box, item, seen, rest, part, partIs }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'Start' });
                c.mount('m', 'menu', {
                    ...menu,
                    onAct(id) {
                        const t = document.createElement('textarea');
                        t.value = `copied ${id}`;
                        document.body.append(t);
                        t.select();
                        window.copied = document.execCommand('copy');
                        t.remove();
                    },
                });
                const target = document.createElement('textarea');
                target.id = 'paste';
                c.root.append(target);
            }, MENU);
            const pasted = async (): Promise<string> => {
                await page.locator('#paste').click();
                await page.locator('#paste').fill('');
                await page.keyboard.press('ControlOrMeta+V');
                await rest();
                return page.locator('#paste').inputValue();
            };
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await item('Rename').click();
            ok(await page.evaluate(() => window.copied), 'menu: execCommand says yes');
            await rest(300);
            ok(await partIs('trigger'), `the focus is given back (${await part()})`);
            const first = await pasted();
            ok(first === 'copied rename', `and it is in the clipboard (${first})`);
            await page.evaluate(() => {
                const c = window.conformance;
                c.handle('b').focus();
                c.mount('q', 'dialog', {
                    kind: 'alert', title: 'Copy?', closeLabel: 'No',
                    actions: [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }],
                    onAct(id) {
                        const t = document.createElement('textarea');
                        t.value = `copied ${id}`;
                        document.body.append(t);
                        t.select();
                        window.copied = document.execCommand('copy');
                        t.remove();
                    },
                });
            });
            const question = page.getByRole('alertdialog', { name: 'Copy?' });
            await seen(question);
            await rest(150);
            await page.evaluate(() => { window.copied = null; });
            await question.getByRole('button', { name: 'Yes' }).click();
            ok(await page.evaluate(() => window.copied), 'question: execCommand says yes');
            await rest(300);
            ok(await partIs('root'), `the focus is given back (${await part()})`);
            const second = await pasted();
            ok(second === 'copied yes', `and it is in the clipboard (${second})`);
        },
    },
    {
        title: 'what the act opens or focuses waits, what the app took stays with it',
        async play({ page, ok, box, item, seen, rest, part, calls, partIs, until }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                const input = document.createElement('input');
                input.id = 'app';
                c.root.append(input);
                c.mount('m', 'menu', {
                    ...menu,
                    onAct(id) {
                        if (id === 'rename') { input.focus(); return; }
                        c.mount('q', 'dialog', {
                            kind: 'alert', title: 'Really?', closeLabel: 'No',
                            actions: [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes', tone: 'danger' }],
                        });
                    },
                });
            }, MENU);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await item('Rename').click();
            await rest(350);
            ok(await page.evaluate(() => document.activeElement?.id) === 'app', `the app's field keeps the focus the act gave it (${await part()})`);
            await box('m').getByRole('button').click();
            await seen(item('Delete'));
            await rest(100);
            await item('Delete').dblclick();
            const question = page.getByRole('alertdialog', { name: 'Really?' });
            ok(await seen(question), 'the question opens');
            // The focus comes when the menu has left, however long that takes here; a second click would act after it.
            await until(() => [...document.querySelectorAll('[role=alertdialog]')].some((e) => e.contains(document.activeElement)), undefined, 4000);
            await rest(300);
            ok(await question.isVisible() && await question.evaluate((e) => e.contains(document.activeElement)), `double click: it stays, the focus inside (${await part()})`);
            ok((await calls('m', 'onAct')).filter((l) => l.args[0] === 'delete').length === 1, 'a single act');
            await page.mouse.click(8, 8);
            await rest(250);
            ok(await question.isVisible(), 'a click outside does not close a question');
            await page.keyboard.press('Escape');
            await rest(300);
            ok(await partIs('trigger'), `Escape closes it, the focus goes back to the menu it came from (${await part()})`);
        },
    },
    {
        title: 'question: a press on what is around it leaves the focus inside, and Escape still answers',
        async play({ page, ok, seen, rest, part, calls, until }) {
            await page.evaluate(() => {
                window.conformance.mount('q', 'dialog', {
                    kind: 'alert', title: 'Really?', closeLabel: 'No',
                    actions: [{ id: 'no', label: 'No', safe: true }, { id: 'yes', label: 'Yes', tone: 'danger' }],
                });
            });
            const question = page.getByRole('alertdialog', { name: 'Really?' });
            const inside = () => question.evaluate((e) => e.contains(document.activeElement));
            ok(await seen(question), 'the question opens');
            // The second click of a double one on what asked: it lands on the veil while the question is still coming.
            await page.mouse.click(8, 8);
            await until(() => [...document.querySelectorAll('[role=alertdialog]')].some((e) => e.contains(document.activeElement)), undefined, 3000);
            await rest(300);
            ok(await inside(), `a click while it opens: the focus is inside (${await part()})`);
            const around = page.viewportSize()!;
            for (const [where, x, y] of [['a corner', 8, 8], ['the middle of the veil', around.width / 2, 40], ['the other end', around.width - 8, around.height - 8]] as const) {
                // Read in the first task after the click: a key pressed right then goes where the focus is.
                const atOnce = page.evaluate(() => new Promise<string>((done) => {
                    addEventListener('click', () => setTimeout(() => {
                        const at = document.activeElement;
                        done([...document.querySelectorAll('[role=alertdialog]')].some((e) => e.contains(at)) ? 'inside' : `on ${at?.localName}`);
                    }), { capture: true, once: true });
                    document.documentElement.toggleAttribute('data-listens', true);
                }));
                await page.locator('[data-listens]').waitFor({ state: 'attached' });
                await page.mouse.click(x, y);
                const now = await atOnce;
                await page.evaluate(() => document.documentElement.removeAttribute('data-listens'));
                ok(now === 'inside', `a click on ${where}: the focus is inside at once (${now})`);
                await page.mouse.dblclick(x, y);
                await rest(120);
                ok(await inside(), `a double click on ${where}: and it stays there (${await part()})`);
            }
            const before = (await calls('q', 'onOpenChange')).length;
            await page.keyboard.press('Escape');
            await rest(200);
            const said = (await calls('q', 'onOpenChange')).slice(before);
            ok(said.length === 1 && said[0]!.args[0] === false && said[0]!.args[1] === 'escape', `Escape answers it (${JSON.stringify(said.map((l) => l.args))})`);
        },
    },
    {
        title: 'Escape does not get out, seen from document',
        async play({ page, ok, box, item, seen, gone, rest, trigger, isNativeSelect, options }) {
            await page.evaluate(({ menu, ask, groups }) => {
                const c = window.conformance;
                window.escapes = 0;
                document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) window.escapes!++; });
                c.mount('m', 'menu', menu);
                c.mount('s', 'select', { label: 'Model', value: null, groups, search: { placeholder: 'Search', empty: 'Nothing' } });
                c.mount('d', 'dialog', { ...ask, open: false, onOpenChange: c.follow('d') });
            }, { menu: MENU, ask: DIALOG, groups: GROUPS });
            const got = () => page.evaluate(() => { const n = window.escapes; window.escapes = 0; return n; });
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.keyboard.press('Escape');
            await rest(250);
            ok(await got() === 0, 'menu');
            if (!(await isNativeSelect('s'))) {
                await trigger('s').click();
                await seen(options().first());
                await rest(100);
                await page.keyboard.press('Escape');
                await rest(250);
                ok(await got() === 0, 'list');
            }
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            await seen(page.getByRole('dialog', { name: 'Settings' }));
            await rest(150);
            await page.keyboard.press('Escape');
            await gone(page.getByRole('dialog', { name: 'Settings' }));
            await rest(100);
            ok(await got() === 0, 'dialog');
            // A tooltip on the button that has the focus again takes an Escape of its own.
            if (await page.getByRole('tooltip').filter({ visible: true }).count()) {
                await page.keyboard.press('Escape');
                await rest(300);
                await got();
            }
            await page.keyboard.press('Escape');
            await rest();
            ok(await got() === 1, 'nothing open: the key is the app’s');
        },
    },
    {
        title: 'field: emptied by the app, Escape with and without a listener in a dialog',
        async play({ page, ok, box, seen, gone, rest }) {
            await page.evaluate(() => {
                const c = window.conformance;
                c.mount('f', 'field', {
                    label: 'Title', value: '',
                    onValue(v) { c.update<'field'>('f', { value: v }); },
                    onEnter() { c.update<'field'>('f', { value: '' }); },
                });
            });
            const field = box('f').getByRole('textbox');
            await field.click();
            await page.keyboard.type('abc');
            await page.keyboard.press('Enter');
            await rest(120);
            ok(await field.inputValue() === '', `emptied (${await field.inputValue()})`);
            await page.keyboard.type('de');
            await rest();
            ok(await field.inputValue() === 'de', 'and one writes again');
            for (const listens of [false, true]) {
                const who = listens ? 'with' : 'without';
                await page.evaluate(({ name, listening, ask }) => {
                    const c = window.conformance;
                    const content = document.createElement('div');
                    c.mount(`i-${name}`, 'field', { label: 'Inside', onEscape: listening ? () => {} : null }, { parent: content, owner: c.root });
                    c.mount(`d-${name}`, 'dialog', { ...ask, open: true, content, onOpenChange: c.follow(`d-${name}`) });
                }, { name: who, listening: listens, ask: DIALOG });
                const dialog = page.getByRole('dialog', { name: 'Settings' });
                await seen(dialog);
                const inside = box(`i-${who}`).getByRole('textbox');
                await seen(inside);
                await rest(100);
                await inside.click();
                await page.keyboard.press('Escape');
                // Its exit takes as long as the machine needs; staying is what a fixed time can tell.
                const closed = listens ? (await rest(300), !(await dialog.isVisible())) : await gone(dialog);
                ok(closed !== listens, `${who} a listener, the dialog ${closed ? 'closes' : 'stays'}`);
                await page.evaluate((name) => window.conformance.destroy(name), `d-${who}`);
                await rest(300);
            }
        },
    },
    {
        title: 'changing the kit, or removing the opener, with a surface open',
        async play({ page, ok, until, box, item, seen, gone, roleMenu, rest, part, partIs }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                c.mount('b', 'button', { label: 'Opener' });
                c.mount('x', 'button', { label: 'Neighbour' });
                c.mount('m', 'menu', menu);
            }, MENU);
            const openMenus = () => roleMenu().filter({ visible: true }).count();
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(150);
            await page.evaluate(() => window.conformance.useKit(null));
            await rest(300);
            ok(await openMenus() === 1, 'menu open, to native: a single menu, open');
            ok(await until(() => window.conformance.part() !== 'BODY'), `the focus holds (${await part()})`);
            await page.keyboard.press('Escape');
            ok(await gone(roleMenu().first()), 'Escape closes it');
            await rest();
            ok(await partIs('trigger'), `focus given back (${await part()})`);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await page.evaluate(() => window.conformance.useKit());
            await rest(400);
            ok(await openMenus() === 1, 'and back: still open');
            ok(await until(() => window.conformance.part() !== 'BODY'), `the focus holds (${await part()})`);
            await page.keyboard.press('Escape');
            await gone(roleMenu().first());
            await rest(200);
            await page.evaluate(() => window.conformance.handle('b').focus());
            await rest(100);
            await page.evaluate(() => {
                window.conformance.mount('q', 'dialog', {
                    kind: 'alert', title: 'Delete?', closeLabel: 'No', actions: [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }],
                });
            });
            const question = page.getByRole('alertdialog', { name: 'Delete?' });
            await seen(question);
            await rest(150);
            await page.evaluate(() => window.conformance.destroy('b'));
            await question.getByRole('button', { name: 'No' }).click();
            await gone(question);
            await rest(300);
            ok(await part() !== 'BODY', `the opener is gone, the focus goes beside it (${await part()})`);
        },
    },
    {
        title: 'what is already open does not replay its entrance',
        async play({ page, ok, has, box, item, seen, rest, until }) {
            if (has.menu !== 'component') return; // the browser's elements have no layer of ours to move
            await page.evaluate((menu) => {
                const c = window.conformance;
                window.born = 0;
                const style = document.createElement('style');
                style.textContent = '@keyframes born{from{opacity:.2}} .witness{position:fixed;top:4px;right:4px;animation:born .05s}';
                document.head.append(style);
                document.addEventListener('animationstart', (e) => { if (e.animationName === 'born') window.born!++; });
                c.mount('m', 'menu', menu);
                c.mount('n', 'menu', { ...menu, trigger: { label: 'Other', icon: 'more' } });
            }, MENU);
            await box('m').getByRole('button').click();
            await seen(item('Rename'));
            await rest(100);
            await page.keyboard.press('Escape');
            await rest(250);
            await page.evaluate(() => {
                const notice = document.createElement('div');
                notice.className = 'witness';
                notice.textContent = 'A notice of the app';
                document.querySelector('[data-aparte-layer]')!.append(notice);
            });
            await until(() => window.born! >= 1);
            ok(await page.evaluate(() => window.born) === 1, 'a notice in the layer appears once');
            await box('n').getByRole('button').click();
            await seen(item('Rename'));
            await rest(200);
            const born = await page.evaluate(() => window.born);
            ok(born === 1, `a menu opens: it does not appear again (${born})`);
            ok(await item('Rename').isVisible(), 'and the menu shows');
        },
    },
    {
        title: 'chat in a Shadow DOM, the kit’s sheet inside it',
        async play({ page, ok, item, seen, still, gone, rest, calls }) {
            await page.evaluate(async ({ menu, ask }) => {
                const c = window.conformance;
                const host = document.createElement('div');
                c.root.append(host);
                const shadow = host.attachShadow({ mode: 'open' });
                // A copy of a `<link>` is read again: nothing is dressed before it has been.
                await Promise.all([...document.querySelectorAll('style,link[rel=stylesheet]:not([disabled])')].map((sheet) => {
                    const copy = sheet.cloneNode(true) as HTMLElement;
                    const read = copy.matches('link') ? new Promise((done) => { copy.onload = copy.onerror = done; }) : null;
                    shadow.append(copy);
                    return read;
                }));
                const chat = document.createElement('div');
                chat.setAttribute('data-aparte-chat', '');
                chat.style.setProperty('--probe', 'seen');
                shadow.append(chat);
                window.shadowChat = chat;
                c.mount('m', 'menu', menu, { parent: chat });
                c.mount('d', 'dialog', { ...ask, open: false, onOpenChange: c.follow('d') }, { parent: chat });
                c.mount('l', 'field', { label: 'Title' }, { parent: chat });
            }, { menu: MENU, ask: DIALOG });
            await rest(300);
            await page.getByRole('button', { name: 'Open menu' }).click();
            ok(await seen(item('Rename')), 'the menu opens');
            await still(item('Rename'));
            ok(await item('Rename').evaluate((e) => e.getRootNode() === window.shadowChat!.getRootNode()
                && getComputedStyle(e).getPropertyValue('--probe') === 'seen'), 'it is in the chat, and wears its variables');
            ok(await item('Rename').evaluate((e) => {
                const menu = e.closest('[role=menu]')!;
                const r = menu.getBoundingClientRect();
                // A surface is dressed by a border or by a shadow, its own or that of the box around it.
                let dressed = false;
                for (let at: Element | null = menu; at && !dressed && !at.matches('[data-aparte-layer]'); at = at.parentElement) {
                    const s = getComputedStyle(at);
                    dressed = s.borderTopWidth !== '0px' || s.boxShadow !== 'none';
                }
                return r.width > 80 && r.width < 500 && dressed;
            }), 'it is dressed');
            await rest(100);
            await item('Rename').click();
            await rest(300);
            ok((await calls('m', 'onAct'))[0]?.args[0] === 'rename', 'it can be picked');
            ok(await page.evaluate(() => !!(window.shadowChat!.getRootNode() as ShadowRoot).activeElement), 'the focus is given back inside');
            await page.evaluate(() => window.conformance.update<'dialog'>('d', { open: true }));
            const dialog = page.getByRole('dialog', { name: 'Settings' });
            ok(await seen(dialog), 'the dialog opens');
            await rest(150);
            await page.keyboard.press('Escape');
            ok(await gone(dialog), 'Escape closes it');
            await page.evaluate(() => (window.shadowChat!.getRootNode() as ShadowRoot).host.remove());
            await rest(300);
        },
    },
    {
        title: 'layer: the app opens its <dialog> afterwards, the menu comes in front',
        async play({ page, ok, box, item, seen, rest }) {
            await page.evaluate((menu) => {
                const c = window.conformance;
                const host = document.createElement('dialog');
                host.id = 'host';
                host.style.cssText = 'width:600px;height:400px';
                const chat = c.root.firstElementChild!;
                c.root.append(host);
                host.append(chat);
                host.showModal();
                c.mount('m', 'menu', menu, { parent: chat });
            }, MENU);
            for (const turn of ['first', 'second']) {
                await box('m').getByRole('button').click();
                await seen(item('Rename'));
                // Once its entrance has run: a menu still at its first picture answers for its panel.
                ok(await item('Rename').evaluate(async (e) => {
                    for (let i = 0; i < 20; i++) {
                        const r = e.getBoundingClientRect();
                        if (e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) return true;
                        await new Promise((next) => { setTimeout(next, 100); });
                    }
                    return false;
                }), `${turn} opening of the window: the menu is in front`);
                await page.keyboard.press('Escape');
                await rest(250);
                await page.evaluate(() => { const h = document.querySelector<HTMLDialogElement>('#host')!; h.close(); h.showModal(); });
                await rest(100);
            }
        },
    },
];
