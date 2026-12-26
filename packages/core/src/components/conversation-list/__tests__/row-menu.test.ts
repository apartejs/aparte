// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import '../aparte-conversation-list.js';
import type { AparteConversationListItem } from '../aparte-conversation-list.js';
import { answer, choose, itemsOf, menuIn, openMenu, part, questionIn } from '../../../__tests__/role-hooks.js';

type ListEl = HTMLElement & { conversations: AparteConversationListItem[] };

function mount(items: AparteConversationListItem[]): ListEl {
    const el = document.createElement('aparte-conversation-list') as ListEl;
    document.body.appendChild(el);
    el.conversations = items;
    return el;
}

const rowOf = (el: ListEl, id: string): HTMLElement => el.querySelector<HTMLElement>(`[data-conv-id="${id}"]`)!;
const moreOf = (el: ListEl, id: string): HTMLElement => part(rowOf(el, id), 'trigger');
const listen = (el: ListEl, name: string): unknown[] => {
    const seen: unknown[] = [];
    el.addEventListener(name, (e) => seen.push((e as CustomEvent).detail));
    return seen;
};
const key = (el: Element, k: string): void => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};

afterEach(() => { document.body.innerHTML = ''; });

describe('aparte-conversation-list — the row menu', () => {
    it('opens one menu, named after the row, with rename / pin / archive / delete', () => {
        const el = mount([{ id: 'c1', title: 'Hello' }]);
        const menu = openMenu(rowOf(el, 'c1'));

        expect(menu.getAttribute('aria-label')).toBe('Hello');
        expect(moreOf(el, 'c1').getAttribute('aria-expanded')).toBe('true');
        expect(itemsOf(menu).map((b) => b.textContent!.trim())).toEqual(['Rename', 'Pin', 'Archive', 'Delete']);
    });

    it('is one menu at a time: opening a second row closes the first', () => {
        const el = mount([{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two' }]);
        openMenu(rowOf(el, 'c1'));
        openMenu(rowOf(el, 'c2'));

        expect([...el.querySelectorAll<HTMLElement>('[role="menu"]')].filter((m) => !m.hidden)).toHaveLength(1);
        expect(moreOf(el, 'c1').getAttribute('aria-expanded')).toBe('false');
        expect(moreOf(el, 'c2').getAttribute('aria-expanded')).toBe('true');
    });

    it('a second click on the same ⋯ closes its menu', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        openMenu(rowOf(el, 'c1'));
        moreOf(el, 'c1').click();
        expect(menuIn(el)).toBeNull();
    });

    it('a pointerdown outside closes it; one on the ⋯ itself does not (the click toggles)', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        openMenu(rowOf(el, 'c1'));
        moreOf(el, 'c1').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menuIn(el), 'still open').not.toBeNull();

        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menuIn(el)).toBeNull();
    });

    it('a scroll of the page closes it — the placement was measured once', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        openMenu(rowOf(el, 'c1'));
        document.dispatchEvent(new Event('scroll'));
        expect(menuIn(el)).toBeNull();
    });

    it('a scroll of the sidebar it is in closes it, the menu being in the row; a reply streaming in beside it does not', () => {
        const sidebar = document.createElement('aside');
        const transcript = document.createElement('main');
        document.body.append(sidebar, transcript);
        const el = mount([{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two' }]);
        sidebar.append(el);
        openMenu(rowOf(el, 'c1'));
        transcript.dispatchEvent(new Event('scroll'));
        expect(menuIn(el), 'still open').not.toBeNull();
        sidebar.dispatchEvent(new Event('scroll'));
        expect(menuIn(el)).toBeNull();

        // The context menu, opened on a row, the same.
        rowOf(el, 'c2').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
        expect(menuIn(el)).not.toBeNull();
        transcript.dispatchEvent(new Event('scroll'));
        expect(menuIn(el), 'still open').not.toBeNull();
        sidebar.dispatchEvent(new Event('scroll'));
        expect(menuIn(el)).toBeNull();
    });

    it('a click on its ⋯ in WebKit closes it: the press blurs the item with nowhere to go first', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        const menu = openMenu(rowOf(el, 'c1'));
        const item = menu.querySelector<HTMLElement>('[role="menuitem"]')!;
        moreOf(el, 'c1').dispatchEvent(new Event('pointerdown', { bubbles: true }));
        item.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
        document.dispatchEvent(new Event('pointerup', { bubbles: true }));
        moreOf(el, 'c1').click();
        expect(menuIn(el)).toBeNull();
        expect(moreOf(el, 'c1').getAttribute('aria-expanded')).toBe('false');
    });

    it('re-assigning conversations while a menu is open keeps it, and draws the rows cleanly once it closes', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        openMenu(rowOf(el, 'c1'));
        el.conversations = [{ id: 'c1', title: 'One again' }];
        expect(menuIn(el), 'the menu is the reader\'s: it is not closed under them').not.toBeNull();
        key(menuIn(el)!, 'Escape');
        expect(menuIn(el)).toBeNull();
        expect(moreOf(el, 'c1').getAttribute('aria-expanded')).toBe('false');
        expect(el.textContent).toContain('One again');
    });

    it('pin fires aparte-conversation-pin; on a pinned row the same item fires unpin', () => {
        const el = mount([{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two', pinnedAt: 1 }]);
        const pinned = listen(el, 'aparte-conversation-pin');
        const unpinned = listen(el, 'aparte-conversation-unpin');

        openMenu(rowOf(el, 'c1'));
        choose(menuIn(el)!, 'Pin');
        choose(openMenu(rowOf(el, 'c2')), 'Unpin');

        expect(pinned).toEqual([{ id: 'c1' }]);
        expect(unpinned).toEqual([{ id: 'c2' }]);
        expect(menuIn(el), 'the menu closes on a choice').toBeNull();
    });

    it('archive fires aparte-conversation-archive; on an archived row it fires unarchive', () => {
        const el = mount([{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two', archivedAt: 1 }]);
        const archived = listen(el, 'aparte-conversation-archive');
        const unarchived = listen(el, 'aparte-conversation-unarchive');

        openMenu(rowOf(el, 'c1'));
        choose(menuIn(el)!, 'Archive');
        choose(openMenu(rowOf(el, 'c2')), 'Unarchive');

        expect(archived).toEqual([{ id: 'c1' }]);
        expect(unarchived).toEqual([{ id: 'c2' }]);
    });

    describe('delete asks first', () => {
        it('shows the question with the title, and Cancel fires nothing', () => {
            const el = mount([{ id: 'c1', title: 'Deploy checklist' }]);
            const deleted = listen(el, 'aparte-conversation-delete');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Delete');

            expect(questionIn(el)!.textContent).toContain('Delete “Deploy checklist”?');
            expect(deleted, 'asking is not deleting').toEqual([]);
            answer(el, 'Cancel');

            expect(deleted).toEqual([]);
            expect(menuIn(el)).toBeNull();
        });

        it('confirming fires aparte-conversation-delete once and closes', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const deleted = listen(el, 'aparte-conversation-delete');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Delete');
            answer(el, 'Delete');

            expect(deleted).toEqual([{ id: 'c1' }]);
            expect(menuIn(el)).toBeNull();
        });

        it('the question is a dialog, so no bare button sits under role="menu"', () => {
            // axe: `aria-required-children` — a `role="menu"` may hold menuitems and
            // nothing else, and the two answers are buttons. They are not menu items
            // either: the confirm step is a question, so the popover says what it is
            // for as long as it asks, and `_openMenu` makes it a menu again.
            const el = mount([{ id: 'c1', title: 'Deploy checklist' }]);
            openMenu(rowOf(el, 'c1'));
            const bare = (): Element[] => Array.from(el.querySelectorAll('[role="menu"] button'))
                .filter((b) => b.getAttribute('role') !== 'menuitem');
            expect(bare(), 'the items are menuitems').toEqual([]);

            choose(menuIn(el)!, 'Delete');

            const question = questionIn(el)!;
            const label = question.getAttribute('aria-label') ?? document.getElementById(question.getAttribute('aria-labelledby')!)!.textContent;
            expect(label, 'named by the question it asks').toContain('Deploy checklist');
            expect(bare(), 'the two answers are not menu items under a menu').toEqual([]);
        });

        it('a hostile title cannot break out of the question', () => {
            const el = mount([{ id: 'c1', title: '<img src=x onerror="window.__pwned=1">' }]);
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Delete');
            expect(el.querySelector('img')).toBeNull();
            expect(questionIn(el)!.textContent).toContain('<img src=x');
        });
    });

    describe('rename', () => {
        it('swaps the title for an input holding the current title, focused and selected', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');

            const input = rowOf(el, 'c1').querySelector<HTMLInputElement>('input')!;
            expect(input).not.toBeNull();
            expect(input.value).toBe('One');
            expect(input.getAttribute('aria-label')).toBe('Conversation title');
            expect(document.activeElement).toBe(input);
            expect(rowOf(el, 'c1').querySelector('.aparte-conv-item__select'), 'the title button is gone while editing').toBeNull();
        });

        it('Enter commits the trimmed title and puts the focus back on the row', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const renamed = listen(el, 'aparte-conversation-rename');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            const input = el.querySelector<HTMLInputElement>('input')!;
            input.value = '  Two  ';
            key(input, 'Enter');

            expect(renamed).toEqual([{ id: 'c1', title: 'Two' }]);
            expect(el.querySelector('input')).toBeNull();
            expect(document.activeElement).toBe(rowOf(el, 'c1').querySelector('.aparte-conv-item__select'));
        });

        it('Escape cancels: no event, the title button is back', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const renamed = listen(el, 'aparte-conversation-rename');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            const input = el.querySelector<HTMLInputElement>('input')!;
            input.value = 'Two';
            key(input, 'Escape');

            expect(renamed).toEqual([]);
            expect(el.querySelector('input')).toBeNull();
            expect(rowOf(el, 'c1').textContent).toContain('One');
        });

        it('an unchanged or emptied title fires nothing', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const renamed = listen(el, 'aparte-conversation-rename');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            key(el.querySelector('input')!, 'Enter');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            el.querySelector<HTMLInputElement>('input')!.value = '   ';
            key(el.querySelector('input')!, 'Enter');

            expect(renamed).toEqual([]);
        });

        it('leaving the field commits once — the blur a removal causes does not commit again', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const renamed = listen(el, 'aparte-conversation-rename');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            const input = el.querySelector<HTMLInputElement>('input')!;
            input.value = 'Two';
            input.blur();

            expect(renamed).toEqual([{ id: 'c1', title: 'Two' }]);
        });

        it('typing Enter in the input does not select the row', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            const selected = listen(el, 'aparte-conversation-select');
            openMenu(rowOf(el, 'c1'));
            choose(menuIn(el)!, 'Rename');
            const input = el.querySelector<HTMLInputElement>('input')!;
            input.click();
            key(input, 'Enter');
            expect(selected).toEqual([]);
        });

        // The rename ends by re-rendering the list, so the field the reader was in stops
        // existing. Enter and Escape put the row back under the keyboard; the third exit
        // — Tab, or a click somewhere else — dropped it on `<body>`, and the next Tab
        // restarted at the top of the page.
        const startRename = (el: ListEl, id: string): HTMLInputElement => {
            openMenu(rowOf(el, id));
            choose(menuIn(el)!, 'Rename');
            return el.querySelector<HTMLInputElement>('input')!;
        };
        /** Where the focus lands is known once the field has said it was left. */
        const settled = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

        it('leaving the field for somewhere in the list puts the row back under the keyboard', async () => {
            const el = mount([{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two' }]);
            const input = startRename(el, 'c1');
            input.value = 'Renamed';
            input.blur(); // a click on a row, which takes no focus
            await settled();

            expect(document.activeElement).toBe(rowOf(el, 'c1').querySelector('.aparte-conv-item__select'));
        });

        it('keeps the row focused when the host re-assigns conversations on the rename event', () => {
            const el = mount([{ id: 'c1', title: 'One' }]);
            el.addEventListener('aparte-conversation-rename', (e) => {
                const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
                el.conversations = [{ id, title }];
            });
            const input = startRename(el, 'c1');
            input.value = 'Two';
            key(input, 'Enter');

            expect(rowOf(el, 'c1').textContent).toContain('Two');
            expect(document.activeElement).toBe(rowOf(el, 'c1').querySelector('.aparte-conv-item__select'));
        });

        it('does not pull the focus back when it went to a live control outside the list', async () => {
            const outside = document.createElement('button');
            document.body.appendChild(outside);
            const el = mount([{ id: 'c1', title: 'One' }]);
            const input = startRename(el, 'c1');
            input.value = 'Two';
            outside.focus();
            await settled();

            expect(document.activeElement).toBe(outside);
        });
    });

    it('the ⋯ button is named by the locale and its conversation, and its glyph comes from the icon provider', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        const more = moreOf(el, 'c1');
        expect(more.getAttribute('aria-label')).toBe('Conversation actions: One');
        el.conversations = [{ id: 'c1', title: 'Two' }];
        expect(moreOf(el, 'c1').getAttribute('aria-label')).toBe('Conversation actions: Two');
        expect(more.querySelector('svg')).not.toBeNull();
    });

    it('a menu is placed with fixed coordinates, so the list\'s own overflow cannot clip it', () => {
        const el = mount([{ id: 'c1', title: 'One' }]);
        const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
            top: 100, bottom: 120, left: 200, right: 240, width: 40, height: 20, x: 200, y: 100, toJSON: () => ({}),
        } as DOMRect);
        const menu = openMenu(rowOf(el, 'c1'));
        spy.mockRestore();
        expect(menu.style.top).toBe('124px');
        // End-aligned with the button: left = button.right - menu.width (both 40 here).
        expect(menu.style.left).toBe('200px');
    });
});
