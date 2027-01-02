// @vitest-environment jsdom
/**
 * A host assigns `conversations` on every manager change, and a wrapper on every render of the
 * app around it — often the very array the list holds, mutated in place. A row's open menu and a
 * title being renamed are the reader's: the rows are drawn again once they end, not under them.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-conversation-list.js';
import type { AparteConversationListItem } from '../aparte-conversation-list.js';
import { choose, item, menuIn, openMenu } from '../../../__tests__/role-hooks.js';

type ListEl = HTMLElement & {
    conversations: AparteConversationListItem[];
    renderMeta: ((item: AparteConversationListItem) => HTMLElement | string | null) | null;
};

function mount(items: AparteConversationListItem[]): ListEl {
    const el = document.createElement('aparte-conversation-list') as ListEl;
    document.body.appendChild(el);
    el.conversations = items;
    return el;
}

const rowOf = (el: ListEl, id: string): HTMLElement => el.querySelector<HTMLElement>(`[data-conv-id="${id}"]`)!;

afterEach(() => { document.body.innerHTML = ''; });

describe('rows handed again', () => {
    it('keep a row menu open, with the focus in it, and draw once it closes', () => {
        const items = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
        const el = mount(items);
        const menu = openMenu(rowOf(el, 'b'));
        const focused = document.activeElement;
        expect(menu.contains(focused)).toBe(true);

        items[0]!.title = 'One, renamed';
        el.conversations = items;
        expect(menuIn(el)).toBe(menu);
        expect(document.activeElement).toBe(focused);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(menuIn(el)).toBeNull();
        expect(rowOf(el, 'a').textContent).toContain('One, renamed');
    });

    it('keep a title being renamed, with what was typed, and draw when the rename ends', () => {
        const items = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
        const el = mount(items);
        openMenu(rowOf(el, 'a'));
        choose(menuIn(el)!, 'Rename');
        const input = rowOf(el, 'a').querySelector<HTMLInputElement>('input')!;
        input.value = 'Half typed';

        items.push({ id: 'c', title: 'Three' });
        el.conversations = items;
        expect(rowOf(el, 'a').querySelector('input')).toBe(input);
        expect(input.value).toBe('Half typed');
        expect(document.activeElement).toBe(input);

        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(rowOf(el, 'c')).not.toBeNull();
    });

    it('keep a rename started with the pointer after a render held by the menu', async () => {
        const items = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
        const el = mount(items);
        openMenu(rowOf(el, 'a'));
        el.conversations = items;
        const rename = item(menuIn(el)!, 'Rename');
        rename.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        window.dispatchEvent(new Event('pointerup'));
        rename.click();
        const input = rowOf(el, 'a').querySelector<HTMLInputElement>('input');
        expect(input).not.toBeNull();
        input!.value = 'Half typed';

        await new Promise((r) => setTimeout(r, 5));
        expect(rowOf(el, 'a').querySelector('input')).toBe(input);
        expect(input!.value).toBe('Half typed');

        input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(rowOf(el, 'a').querySelector('input')).toBeNull();
    });

    it('keep an open menu and a rename when handed the same renderMeta again', () => {
        const items = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }];
        const el = mount(items);
        const meta = (): string => 'x';
        el.renderMeta = meta;
        const menu = openMenu(rowOf(el, 'a'));
        el.renderMeta = meta;
        expect(menuIn(el)).toBe(menu);

        choose(menuIn(el)!, 'Rename');
        const input = rowOf(el, 'a').querySelector<HTMLInputElement>('input')!;
        input.value = 'Half typed';
        el.renderMeta = meta;
        expect(rowOf(el, 'a').querySelector('input')).toBe(input);
        expect(input.value).toBe('Half typed');
    });

    it('hold a new renderMeta while a menu is open, and draw it once the menu closes', () => {
        const items = [{ id: 'a', title: 'One' }];
        const el = mount(items);
        const menu = openMenu(rowOf(el, 'a'));
        el.renderMeta = () => 'shared';
        expect(menuIn(el)).toBe(menu);
        expect(el.querySelector('.aparte-conv-item__meta')).toBeNull();

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(el.querySelector('.aparte-conv-item__meta')?.textContent).toBe('shared');
    });
});

describe('the same rows handed again', () => {
    const items = (): AparteConversationListItem[] => [{ id: 'a', title: 'One', updatedAt: 1000 }, { id: 'b', title: 'Two', group: { key: 'g', label: 'Work' } }] as AparteConversationListItem[];

    it('draw nothing: a save during a reply changes no row, however long the list', () => {
        const el = mount(items());
        const row = rowOf(el, 'a');
        el.conversations = items().map((c) => ({ ...c, updatedAt: 2000 }) as AparteConversationListItem);
        expect(rowOf(el, 'a')).toBe(row);
    });

    it('are drawn again for a title, a pin, or an array changed in place', () => {
        const held = items();
        const el = mount(held);
        held[0]!.title = 'Uno';
        el.conversations = held;
        expect(rowOf(el, 'a').textContent).toContain('Uno');
        el.conversations = [{ ...held[0]!, pinnedAt: 1 } as AparteConversationListItem, held[1]!];
        expect(rowOf(el, 'a').classList.contains('aparte-conv-item--pinned')).toBe(true);
    });

    it('are drawn again for the app, whose own mark may say something else', () => {
        const el = mount(items());
        let count = 1;
        el.renderMeta = () => String(count);
        count = 2;
        el.conversations = items();
        expect(rowOf(el, 'a').querySelector('.aparte-conv-item__meta')!.textContent).toBe('2');
    });

    it('come back to a list something emptied', () => {
        const el = mount(items());
        el.replaceChildren();
        el.conversations = items();
        expect(rowOf(el, 'a')).toBeTruthy();
    });

    it('a menu acts on the row as it is now', () => {
        const el = mount(items());
        (el as unknown as { moveTargets: unknown }).moveTargets = [{ key: 'g', label: 'Work' }, { key: 'h', label: 'Home' }];
        el.setAttribute('flat', '');
        el.conversations = [items()[0]!, { ...items()[1]!, group: { key: 'h', label: 'Home' } }];
        openMenu(rowOf(el, 'b'));
        expect(menuIn(el)!.textContent).toContain('Home');
        expect(menuIn(el)!.textContent).not.toContain('Remove from Work');
    });
});
