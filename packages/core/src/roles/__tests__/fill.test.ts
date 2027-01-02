// @vitest-environment node
/** What a kit is handed: every key, whatever was asked. No page here, on purpose. */
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { MenuBodyAsk, Role, RoleAsk, RoleProps, SelectGroup } from '../contract.js';
import { fillActions, fillButton, fillChoice, fillDialog, fillField, fillMenu, fillSelect, fillTabs } from '../fill.js';
import { filterGroups } from '../filter.js';

type Keys<R extends Role> = Record<keyof RoleProps<string>[R], true>;
/** The type is the list: a key added to the contract and forgotten here does not compile. */
const KEYS: { [R in Role]: Keys<R> } = {
    button: { label: true, description: true, badge: true, icon: true, iconOnly: true, tone: true, emphasis: true, size: true, shape: true, disabled: true, pressed: true, expanded: true, keys: true, onAct: true },
    actions: { label: true, size: true, items: true, onAct: true },
    menu: { open: true, onOpenChange: true, onClosed: true, entries: true, loadingLabel: true, onAct: true, label: true, trigger: true, at: true },
    dialog: { open: true, onOpenChange: true, onClosed: true, kind: true, title: true, description: true, closeLabel: true, size: true, content: true, actions: true, onAct: true },
    field: { label: true, hideLabel: true, help: true, error: true, placeholder: true, value: true, multiline: true, maxLength: true, size: true, disabled: true, onValue: true, onLeave: true, onEnter: true, onEscape: true },
    choice: { label: true, hideLabel: true, error: true, multiple: true, options: true, value: true, disabled: true, onValue: true },
    select: { label: true, hideLabel: true, placeholder: true, loadingLabel: true, value: true, groups: true, search: true, emphasis: true, size: true, disabled: true, onValue: true, onOpenChange: true, onGroupOpen: true },
    tabs: { label: true, value: true, doneLabel: true, items: true, onValue: true },
};
const nothing = (): void => {};
const FILLED: { [R in Role]: RoleProps<string>[R] } = {
    button: fillButton({ label: 'A', onAct: nothing }),
    actions: fillActions({ label: 'A', items: [{ id: 'a', label: 'A', menu: { entries: [{ id: 'b', label: 'B' }], onAct: nothing } as never }], onAct: nothing }),
    menu: fillMenu({ label: 'A', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }, { kind: 'group', label: 'G', entries: [{ id: 'c', label: 'C' }] }, { kind: 'sub', id: 's', label: 'S', entries: [] }, { kind: 'separator' }], onAct: nothing }),
    dialog: fillDialog({ title: 'A', closeLabel: 'x', actions: [{ id: 'a', label: 'A' }] }),
    field: fillField({ label: 'A', onValue: nothing }),
    choice: fillChoice({ label: 'A', value: [], options: [{ value: 'a', label: 'A' }], onValue: nothing }),
    select: fillSelect({ label: 'A', value: null, groups: [{ id: 'g', options: [{ value: 'a', label: 'A' }] }], onValue: nothing }),
    tabs: fillTabs({ label: 'A', value: 'a', items: [{ id: 'a', label: 'A' }], onValue: nothing }),
};
/** Every value of a filled ask, however deep, with its path. */
function* leaves(value: unknown, path: string): Generator<[string, unknown]> {
    yield [path, value];
    if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) yield* leaves(v, `${path}.${k}`);
}

describe('an ask reduced to what it must say', () => {
    it.each(Object.keys(KEYS) as Role[])('%s: every key is there, and none is undefined', (role) => {
        expect(Object.keys(FILLED[role]).sort()).toEqual(Object.keys(KEYS[role]).sort());
        for (const [path, value] of leaves(FILLED[role], role)) expect(value, path).not.toBeUndefined();
    });
    it('the pieces inside have all their keys too', () => {
        expect(Object.keys(FILLED.actions.items[0]!).sort()).toEqual(['disabled', 'icon', 'iconOnly', 'id', 'label', 'menu', 'pressed', 'tone']);
        expect(Object.keys(FILLED.menu.entries![0]!).sort()).toEqual(['checked', 'description', 'disabled', 'icon', 'id', 'keepOpen', 'keys', 'kind', 'label', 'tone']);
        expect(Object.keys(FILLED.dialog.actions[0]!).sort()).toEqual(['disabled', 'emphasis', 'id', 'label', 'safe', 'tone']);
        expect(Object.keys(FILLED.choice.options[0]!).sort()).toEqual(['badge', 'description', 'disabled', 'keys', 'label', 'value']);
        expect(Object.keys(FILLED.select.groups[0]!).sort()).toEqual(['id', 'label', 'loading', 'open', 'options']);
        expect(Object.keys(FILLED.tabs.items[0]!).sort()).toEqual(['disabled', 'done', 'id', 'label', 'panelId', 'tabId']);
    });
    it('a key nobody listens to is null, so the kit lets it go on', () => {
        expect([FILLED.field.onEnter, FILLED.field.onEscape]).toEqual([null, null]);
        expect(fillField({ label: 'A', onValue: nothing, onEnter: nothing, onEscape: nothing })).toMatchObject({ onEnter: nothing, onEscape: nothing });
    });
    it('a list has a frame unless it is asked quiet', () => {
        expect(FILLED.select.emphasis).toBe('soft');
        expect(fillSelect({ label: 'A', value: null, groups: [], emphasis: 'quiet', onValue: nothing }).emphasis).toBe('quiet');
    });
    it('a menu still loading says so with null, and an empty one does not', () => {
        const ask = (entries: MenuBodyAsk['entries']) => fillMenu({ label: 'A', entries, onAct: nothing }).entries;
        expect(ask(null)).toBeNull();
        expect(ask([])).toEqual([]);
    });
});

describe('the safe answer of an alert', () => {
    const safe = (...actions: NonNullable<RoleAsk<string>['dialog']['actions']>) =>
        fillDialog({ kind: 'alert', title: 'T', closeLabel: 'x', actions }).actions.filter((a) => a.safe).map((a) => a.id);
    it('is the one named, else the first that destroys nothing, and always exactly one', () => {
        expect(safe({ id: 'yes', label: 'Y', tone: 'danger' }, { id: 'no', label: 'N' })).toEqual(['no']);
        expect(safe({ id: 'a', label: 'A' }, { id: 'b', label: 'B', safe: true })).toEqual(['b']);
        expect(safe({ id: 'a', label: 'A', safe: true }, { id: 'b', label: 'B', safe: true })).toEqual(['a']);
        expect(safe({ id: 'off', label: 'A', disabled: true }, { id: 'on', label: 'B' })).toEqual(['on']);
        expect(safe({ id: 'only', label: 'Y', tone: 'danger' })).toEqual(['only']);
    });
});

describe('filterGroups, for a list whose library has no search', () => {
    const option = (label: string, description: string | null = null) => ({ value: label, label, description, disabled: false });
    const groups: readonly SelectGroup[] = [
        { id: 'a', label: 'Écoles', open: false, loading: false, options: [option('Élan'), option('Cèdre', 'très Léger')] },
        { id: 'b', label: null, open: true, loading: false, options: [option('Mistral')] },
    ];
    const found = (query: string) => filterGroups(groups, query).map((g) => [g.id, g.open, ...g.options.map((o) => o.label)]);
    it('ignores accents and case, reads the second line and the group, and opens what it leaves', () => {
        expect(found('ELAN')).toEqual([['a', true, 'Élan']]);
        expect(found('leger cedre')).toEqual([['a', true, 'Cèdre']]);
        expect(found('ecoles')).toEqual([['a', true, 'Élan', 'Cèdre']]);
        expect(found('zzz')).toEqual([]);
    });
    it('an empty search leaves the very same groups', () => { expect(filterGroups(groups, '  ')).toBe(groups); });
});

it('the contract names the content once, for a page and for a phone', () => {
    expectTypeOf<RoleProps<string>['dialog']['content']>().toEqualTypeOf<string | null>();
});
