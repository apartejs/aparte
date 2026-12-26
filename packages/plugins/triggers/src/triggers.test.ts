// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AparteConfig, aparteGlobalConfig, type AparteComposer, type AparteComposerInput } from '@aparte/core';
import './aparte-triggers.js';
import { AparteTriggers } from './aparte-triggers.js';
import { detectTrigger } from './detect.js';
import { matchRows, mergeRows, scoreItem } from './match.js';
import { collectCommands, commandItems } from './collect.js';
import { setupCommands } from './commands.js';
import type { AparteCollectCommandsEventDetail, AparteCommand, AparteCommandScope, AparteTrigger, AparteTriggerItem } from './types.js';

const SLASH: AparteTrigger = { char: '/', at: 'message' };
const AT: AparteTrigger = { char: '@', at: 'word' };

describe('detectTrigger', () => {
    it('finds the search before the caret', () => {
        expect(detectTrigger('hi @pa', 6, [AT])).toMatchObject({ start: 3, end: 6, query: 'pa' });
    });

    it('reads only what is before the caret', () => {
        expect(detectTrigger('@pa rest', 2, [AT])).toMatchObject({ query: 'p' });
    });

    it('does not open inside an email or a web address', () => {
        expect(detectTrigger('paul@example', 12, [AT])).toBeNull();
        expect(detectTrigger('see https://x', 13, [{ char: '/', at: 'word' }])).toBeNull();
    });

    it('opens after an opening bracket', () => {
        expect(detectTrigger('(@pa', 4, [AT])).toMatchObject({ start: 1 });
    });

    it('holds a message trigger to the start of the draft', () => {
        expect(detectTrigger('/com', 4, [SLASH])).toMatchObject({ query: 'com' });
        expect(detectTrigger('  /com', 6, [SLASH])).toMatchObject({ start: 2 });
        expect(detectTrigger('go /com', 7, [SLASH])).toBeNull();
    });

    it('ends at a space, unless the trigger allows them', () => {
        expect(detectTrigger('@paul r', 7, [AT])).toBeNull();
        expect(detectTrigger('@paul r', 7, [{ ...AT, allowSpaces: true }])).toMatchObject({ query: 'paul r' });
    });

    it('never ends a search with spaces at a line break, or starting on one', () => {
        expect(detectTrigger('@pa\nul', 6, [{ ...AT, allowSpaces: true }])).toBeNull();
        expect(detectTrigger('@ x', 3, [{ ...AT, allowSpaces: true }])).toBeNull();
    });

    it('does not read across a token', () => {
        expect(detectTrigger('@￼x', 3, [AT])).toBeNull();
        expect(detectTrigger('￼ @x', 4, [AT])).toMatchObject({ query: 'x' });
    });

    it('takes the nearest of several triggers', () => {
        expect(detectTrigger('#a @b', 5, [AT, { char: '#' }])).toMatchObject({ trigger: { char: '@' } });
    });

    it('takes a trigger of several characters', () => {
        expect(detectTrigger('::sm', 4, [{ char: '::' }])).toMatchObject({ start: 0, query: 'sm' });
    });

    it('gives up on a very long run', () => {
        expect(detectTrigger(`@${'a'.repeat(70)}`, 71, [AT])).toBeNull();
    });
});

describe('matching', () => {
    const item = (label: string, more: Partial<AparteTriggerItem> = {}): AparteTriggerItem => ({ id: label, label, ...more });

    it('puts a prefix before a substring', () => {
        const rows = matchRows([item('recompact'), item('compact')], 'com', SLASH);
        expect(rows.map((r) => r.item.id)).toEqual(['compact', 'recompact']);
    });

    it('ignores case and accents', () => {
        expect(scoreItem(item('Élise'), 'eli')).toBe(3);
    });

    it('skips the marks a label starts with', () => {
        expect(scoreItem(item('/compact'), 'com')).toBe(3);
    });

    it('finds by a keyword and a description', () => {
        expect(scoreItem(item('x', { keywords: ['alpha'] }), 'alp')).toBe(3);
        expect(scoreItem(item('x', { description: 'the beta one' }), 'beta')).toBe(1);
        expect(scoreItem(item('x'), 'zzz')).toBe(0);
    });

    it('flattens submenus for a search and says where a row comes from', () => {
        const rows = matchRows([item('A', { children: [item('Open')] }), item('B', { children: [item('Open')] })], 'open', SLASH);
        expect(rows.map((r) => r.path)).toEqual([['A'], ['B']]);
    });

    it('lists only the top level with no search', () => {
        expect(matchRows([item('A', { children: [item('Open')] })], '', SLASH)).toHaveLength(1);
    });

    it('takes a matcher of the app', () => {
        const match = (i: AparteTriggerItem) => (i.id === 'b' ? 5 : false);
        expect(matchRows([item('a'), item('b')], 'q', { ...SLASH, match }).map((r) => r.item.id)).toEqual(['b']);
    });

    it('stops at maxItems', () => {
        expect(matchRows([item('a'), item('b')], '', { ...SLASH, maxItems: 1 })).toHaveLength(1);
    });
});

describe('merging a list and the commands', () => {
    const row = (id: string) => ({ item: { id, label: id }, path: [] });

    it('does not repeat an id, and stays within maxItems', () => {
        const merged = mergeRows([row('a'), row('b')], [row('b'), row('c')], SLASH);
        expect(merged.map((r) => r.item.id)).toEqual(['a', 'b', 'c']);
        expect(mergeRows([row('a'), row('b')], [row('c')], { ...SLASH, maxItems: 2 }).map((r) => r.item.id)).toEqual(['a', 'b']);
    });
});

describe('collecting commands', () => {
    const config = new AparteConfig();
    const scope = (cfg: AparteConfig = config): AparteCommandScope => ({
        config: cfg, composer: document.createElement('aparte-composer') as AparteComposer, chat: null, targetId: undefined,
    });
    const listeners: EventListener[] = [];
    const answer = (cfg: AparteConfig, ...commands: AparteCommand[]) => {
        const listener: EventListener = (e) => {
            const { detail } = e as CustomEvent<AparteCollectCommandsEventDetail>;
            if (detail.config === cfg) commands.forEach((c) => detail.add(c));
        };
        listeners.push(listener);
        window.addEventListener('aparte-collect-commands', listener);
    };
    const host = () => document.body.appendChild(document.createElement('div'));

    afterEach(() => {
        listeners.splice(0).forEach((l) => window.removeEventListener('aparte-collect-commands', l));
        document.body.innerHTML = '';
    });

    it('is empty with nobody answering, and throws nothing', () => {
        expect(collectCommands(host(), scope())).toEqual([]);
    });

    it('hears a plugin that imports nothing from here', () => {
        answer(config, { id: 'compact' });
        expect(collectCommands(host(), scope()).map((c) => c.id)).toEqual(['compact']);
    });

    it('ignores the commands of another chat config', () => {
        answer(new AparteConfig(), { id: 'other' });
        expect(collectCommands(host(), scope())).toEqual([]);
    });

    it('keeps the last answer for an id', () => {
        answer(config, { id: 'x', label: 'first' });
        answer(config, { id: 'x', label: 'second' });
        expect(collectCommands(host(), scope()).map((c) => c.label)).toEqual(['second']);
    });

    const items = (commands: AparteCommand[], choices = {}) => commandItems(commands, '/', scope(), choices);

    it('shows the trigger and the name when there is no label', () => {
        expect(items([{ id: 'compact' }])[0]!.label).toBe('/compact');
    });

    it('sorts by order, then as they came', () => {
        expect(items([{ id: 'b' }, { id: 'c', order: 1 }, { id: 'a' }]).map((i) => i.id)).toEqual(['c', 'b', 'a']);
    });

    it('keeps a list of children a list, so a search can look inside it', () => {
        const [parent] = commandItems([{ id: 'model', children: [{ id: 'gpt', label: 'GPT' }] }], '/', scope());
        expect(Array.isArray(parent!.children)).toBe(true);
        expect(matchRows([parent!], 'gp', SLASH).map((r) => r.item.label)).toEqual(['GPT']);
    });

    it('closes only the command whose gate throws', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const items = commandItems([{ id: 'bad', enabled: () => { throw new Error('no'); } }, { id: 'good' }], '/', scope());
        expect(items.map((i) => i.id)).toEqual(['good']);
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('leaves out what is hidden, and what cannot act here', () => {
        expect(items([{ id: 'a', hidden: true }, { id: 'b', enabled: () => false }, { id: 'c', enabled: () => true }]).map((i) => i.id)).toEqual(['c']);
    });

    it('lets the app exclude a command', () => {
        expect(items([{ id: 'a' }, { id: 'b' }], { exclude: ['a'] }).map((i) => i.id)).toEqual(['b']);
    });

    it('lets the app override what a plugin said, even its gate', () => {
        const [row] = items([{ id: 'a', enabled: () => false }], { override: { a: { label: 'Again', enabled: () => true } } });
        expect(row!.label).toBe('Again');
    });

    it('carries a command\'s badge to its row, and lets the app change it', () => {
        expect(items([{ id: 'a', badge: 'On trial' }])[0]!.badge).toBe('On trial');
        expect(items([{ id: 'a', badge: 'On trial' }], { override: { a: { badge: 'Beta' } } })[0]!.badge).toBe('Beta');
        expect(items([{ id: 'a' }])[0]).not.toHaveProperty('badge');
    });
});

describe('<aparte-triggers>', () => {
    function mount(triggers?: readonly AparteTrigger[]) {
        const composer = document.createElement('aparte-composer') as AparteComposer;
        composer.innerHTML = '<aparte-triggers></aparte-triggers><aparte-composer-input></aparte-composer-input>';
        document.body.appendChild(composer);
        const element = composer.querySelector('aparte-triggers') as AparteTriggers;
        if (triggers) element.triggers = triggers;
        const input = composer.querySelector('aparte-composer-input') as AparteComposerInput;
        const editor = input.querySelector('.aparte-ci-editor') as HTMLElement;
        const type = (text: string) => {
            editor.textContent = text;
            const range = document.createRange();
            range.setStart(editor.firstChild ?? editor, text.length);
            range.collapse(true);
            const sel = document.getSelection()!;
            sel.removeAllRanges();
            sel.addRange(range);
            editor.dispatchEvent(new Event('input', { bubbles: true }));
        };
        const key = (name: string, init: KeyboardEventInit = {}) => {
            const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
            editor.dispatchEvent(event);
            return event;
        };
        return { composer, element, input, editor, type, key };
    }
    const options = (el: HTMLElement) => [...el.querySelectorAll('[role="option"]')];
    const labels = (el: HTMLElement) => options(el).map((o) => o.querySelector('.aparte-menu__body')?.firstChild?.textContent ?? o.textContent);
    const active = (el: HTMLElement) => el.querySelector('[aria-selected="true"]')?.querySelector('.aparte-menu__body')?.firstChild?.textContent;
    const list = (...names: string[]): AparteTriggerItem[] => names.map((label) => ({ id: label, label }));
    const flush = async () => {
        for (let i = 0; i < 4; i++) await Promise.resolve();
    };
    const disposers: Array<() => void> = [];

    afterEach(() => {
        disposers.splice(0).forEach((d) => d());
        document.body.innerHTML = '';
        vi.useRealTimers();
    });

    it('removed from its composer, it no longer hears that composer\'s keys', () => {
        // It listens on the composer in the capture phase, and a removal that does not name the
        // phase removes nothing: the old composer kept driving a menu the element opened
        // elsewhere, and Enter typed there was taken from it. No test removed one.
        const { composer, element, key } = mount([{ ...AT, items: list('Paul', 'Peter') }]);
        const other = document.createElement('aparte-composer') as AparteComposer;
        other.innerHTML = '<aparte-composer-input></aparte-composer-input>';
        document.body.appendChild(other);
        other.prepend(element);
        const otherEditor = other.querySelector('.aparte-ci-editor') as HTMLElement;
        otherEditor.textContent = '@';
        const range = document.createRange();
        range.setStart(otherEditor.firstChild!, 1);
        range.collapse(true);
        document.getSelection()!.removeAllRanges();
        document.getSelection()!.addRange(range);
        otherEditor.dispatchEvent(new Event('input', { bubbles: true }));
        expect(element.isOpen, 'open in the composer it moved to').toBe(true);
        expect(active(element)).toBe('Paul');
        // An arrow typed in the composer it left moves nothing in the menu it opened elsewhere.
        key('ArrowDown');
        expect(active(element)).toBe('Paul');
        expect(composer.contains(element)).toBe(false);
    });

    it('draws nothing until a trigger is typed', () => {
        const { element, type } = mount([{ ...AT, items: list('Paul') }]);
        type('hello');
        expect(element.isOpen).toBe(false);
        expect(element.querySelector('[role="listbox"]')).toBeNull();
    });

    it('opens on a trigger and narrows as you type', () => {
        const { element, type } = mount([{ ...AT, items: list('Paul', 'Anna') }]);
        type('@');
        expect(labels(element)).toEqual(['Paul', 'Anna']);
        type('@an');
        expect(labels(element)).toEqual(['Anna']);
    });

    // A command in a state of its own ("On trial") says so on its row. Its group said it only
    // while nothing was searched: the heading goes when the list is filtered.
    describe('a row\'s badge', () => {
        const badgeOf = (row: Element | undefined) => row?.querySelector('.aparte-menu__badge');

        it('sits at the end of the row, as text, whether the list is filtered or not', () => {
            const { element, type } = mount([{ ...AT, items: [{ id: 'c', label: 'Chart', group: 'Tools', badge: '<b>On trial</b>' }, { id: 'p', label: 'Paul' }] }]);
            type('@');
            const [chart, paul] = options(element);
            expect(badgeOf(chart)?.textContent).toBe('<b>On trial</b>');
            expect(badgeOf(chart)?.querySelector('b')).toBeNull();
            expect(chart!.lastElementChild).toBe(badgeOf(chart));
            expect(badgeOf(paul)).toBeNull();
            type('@ch');
            expect(badgeOf(options(element)[0])?.textContent).toBe('<b>On trial</b>');
        });

        it('comes before the chevron of a row that opens a list', () => {
            const { element, type } = mount([{ ...AT, items: [{ id: 'm', label: 'Model', badge: 'New', children: [{ id: 'a', label: 'A' }] }] }]);
            type('@');
            const row = options(element)[0]!;
            expect(badgeOf(row)?.nextElementSibling?.className).toBe('aparte-menu__chevron');
        });

        it('is not drawn into a row the app draws itself', () => {
            const { element, type } = mount([{ ...AT, items: [{ id: 'x', label: 'X', badge: 'Beta', render: () => '<span>mine</span>' }] }]);
            type('@');
            expect(badgeOf(options(element)[0])).toBeNull();
        });
    });

    // A wrapper hands the triggers again on every render of the app around it — the same array
    // when it is memoized, a new one with the same triggers when it is not. The list open under
    // the person's fingers stays open, on the row they were on.
    describe('handed its triggers again', () => {
        it('keeps the list open, on the same row, given the same array', () => {
            const triggers = [{ ...AT, items: list('Paul', 'Anna', 'Zoé') }];
            const { element, type, key } = mount(triggers);
            type('@');
            key('ArrowDown');
            expect(active(element)).toBe('Anna');
            element.triggers = triggers;
            expect(element.isOpen).toBe(true);
            expect(active(element)).toBe('Anna');
        });

        it('keeps it open with a new array holding the same trigger, and shows what it now lists', () => {
            const { element, type, key } = mount([{ ...AT, items: list('Paul', 'Anna') }]);
            type('@');
            key('ArrowDown');
            element.triggers = [{ ...AT, items: list('Paul', 'Anna', 'Zoé') }];
            expect(element.isOpen).toBe(true);
            expect(labels(element)).toEqual(['Paul', 'Anna', 'Zoé']);
            expect(active(element)).toBe('Anna');
        });

        it('draws the array mutated in place', () => {
            const items = list('Paul');
            const triggers = [{ ...AT, items }];
            const { element, type } = mount(triggers);
            type('@');
            items.push({ id: 'Anna', label: 'Anna' });
            element.triggers = triggers;
            expect(labels(element)).toEqual(['Paul', 'Anna']);
        });

        it('keeps a child list open, on its row, while the row that opened it is still listed', () => {
            const tree = (): AparteTriggerItem[] => [
                { id: 'p', label: 'Parent', children: [{ id: 'a', label: 'Child A' }, { id: 'b', label: 'Child B' }] },
                { id: 'q', label: 'Other' },
            ];
            const triggers = [{ ...AT, items: tree() }];
            const { element, type, key } = mount(triggers);
            type('@');
            key('ArrowRight');
            key('ArrowDown');
            const panels = () => [...element.querySelectorAll<HTMLElement>('[role="listbox"]')];
            const child = panels()[1]!;
            expect(active(child)).toBe('Child B');

            element.triggers = triggers;
            expect(panels()).toHaveLength(2);
            expect(panels()[1]).toBe(child);
            expect(active(child)).toBe('Child B');
            expect(active(panels()[0]!), 'the row it opened from').toBe('Parent');

            element.triggers = [{ ...AT, items: tree() }];
            expect(panels()).toHaveLength(2);
            expect(active(panels()[1]!)).toBe('Child B');
            key('Enter');
            expect(element.isOpen).toBe(false);
        });

        it('closes a child list whose row is gone, and keeps the root', () => {
            const { element, type, key } = mount([{ ...AT, items: [{ id: 'p', label: 'Parent', children: list('Child') }, { id: 'q', label: 'Other' }] }]);
            type('@');
            key('ArrowRight');
            element.triggers = [{ ...AT, items: list('Other') }];
            expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(1);
            expect(labels(element)).toEqual(['Other']);
        });

        it('closes when the trigger it shows is no longer there', () => {
            const { element, type } = mount([{ ...AT, items: list('Paul') }]);
            type('@');
            element.triggers = [SLASH];
            expect(element.isOpen).toBe(false);
        });
    });

    describe('beside a question or an approval', () => {
        it('closes when something else in the composer takes the focus', () => {
            const { composer, element, editor, type } = mount([{ ...AT, items: list('Paul') }]);
            type('@');
            expect(element.isOpen).toBe(true);
            const card = composer.appendChild(document.createElement('button'));
            editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: card }));
            expect(element.isOpen).toBe(false);
        });

        it('closes when a panel opens, and does not come back behind it', () => {
            const { composer, element, type } = mount([{ ...AT, items: list('Paul') }]);
            type('@');
            composer.showPanel(document.createElement('div'), { mode: 'none' });
            expect(element.isOpen).toBe(false);
            document.dispatchEvent(new Event('selectionchange'));
            expect(element.isOpen).toBe(false);
        });
    });

    it('starts on the first row that can be chosen, in the order they are drawn', () => {
        const { element, type } = mount([{ ...AT, items: [
            { id: 'a', label: 'A', group: 'one', disabled: true },
            { id: 'b', label: 'B', group: 'two' },
            { id: 'c', label: 'C', group: 'one', disabled: true },
        ] }]);
        type('@');
        expect(active(element)).toBe('B');
    });

    it('does not open the submenu of a disabled row', () => {
        const { element, type, key } = mount([{ ...AT, items: [{ id: 'x', label: 'X', disabled: true, children: list('a') }] }]);
        type('@');
        key('ArrowRight');
        expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(1);
    });

    it('does not reopen on a text that starts with the trigger', () => {
        const { element, input, type, key } = mount([{ ...AT, items: [{ id: 'p', label: 'Paul', insert: '@paul' }] }]);
        type('@');
        key('Enter');
        document.dispatchEvent(new Event('selectionchange'));
        expect(input.getValue()).toBe('@paul');
        expect(element.isOpen).toBe(false);
    });

    it('does not double a trigger the label already has', () => {
        const { input, type, key } = mount([{ ...AT, items: list('@paul') }]);
        type('@');
        key('Enter');
        expect(input.getTokens()[0]!.text).toBe('@paul');
    });

    it('keeps following the page after a search that found nothing', () => {
        const { type } = mount([{ ...AT, items: list('Paul') }]);
        type('@');
        const remove = vi.spyOn(window, 'removeEventListener');
        type('@zz');
        expect(remove).not.toHaveBeenCalledWith('resize', expect.anything());
        remove.mockRestore();
    });

    it('closes on a list with nothing to offer', () => {
        const { element, type } = mount([{ ...AT, items: list('Paul') }]);
        type('@zz');
        expect(element.isOpen).toBe(false);
    });

    it('moves with the arrows, wraps, and skips what is disabled', () => {
        const items: AparteTriggerItem[] = [{ id: 'a', label: 'a' }, { id: 'b', label: 'b', disabled: true }, { id: 'c', label: 'c' }];
        const { element, type, key } = mount([{ ...AT, items }]);
        type('@');
        expect(active(element)).toBe('a');
        key('ArrowDown');
        expect(active(element)).toBe('c');
        key('ArrowDown');
        expect(active(element)).toBe('a');
        key('ArrowUp');
        expect(active(element)).toBe('c');
    });

    it('Enter chooses and does not send; Enter sends once closed', () => {
        const { composer, element, type, key, editor } = mount([{ ...AT, items: list('Paul') }]);
        let sends = 0;
        composer.addEventListener('aparte-send', () => { sends += 1; });
        type('@');
        const enter = key('Enter');
        expect(enter.defaultPrevented).toBe(true);
        expect(sends).toBe(0);
        expect(element.isOpen).toBe(false);
        expect(editor.querySelector('.aparte-inline-token')!.textContent).toBe('Paul');
        key('Enter');
        expect(sends).toBe(1);
    });

    it('never takes Enter during a composition', () => {
        const { element, type, key } = mount([{ ...AT, items: list('Paul') }]);
        type('@');
        const enter = key('Enter', { isComposing: true });
        expect(enter.defaultPrevented).toBe(false);
        expect(element.isOpen).toBe(true);
    });

    it('does not reopen after Escape until the caret leaves the trigger', () => {
        const { element, type, key } = mount([{ ...AT, items: list('Paul') }]);
        type('@p');
        key('Escape');
        expect(element.isOpen).toBe(false);
        type('@pa');
        expect(element.isOpen).toBe(false);
        type('');
        type('@');
        expect(element.isOpen).toBe(true);
    });

    it('inserts what the row says, in place of the trigger', () => {
        const items: AparteTriggerItem[] = [{ id: 'hi', label: 'Hi', insert: 'Hello there' }];
        const { input, type, key } = mount([{ ...AT, items }]);
        type('@h');
        key('Enter');
        expect(input.getValue()).toBe('Hello there');
    });

    it('puts a default token with the kind of the trigger and the data of the row', () => {
        const items: AparteTriggerItem[] = [{ id: 'p', label: 'Paul', data: { id: 7 } }];
        const { input, type, key } = mount([{ ...AT, kind: 'mention', items }]);
        type('@');
        key('Tab');
        expect(input.getTokens()).toMatchObject([{ label: 'Paul', text: '@Paul', kind: 'mention', data: { id: 7 } }]);
    });

    it('runs a command, removing what was typed', async () => {
        const run = vi.fn();
        const { input, type, key } = mount([{ ...SLASH, items: [{ id: 'go', label: 'go', run }] }]);
        type('/g');
        key('Enter');
        await flush();
        expect(input.getValue()).toBe('');
        expect(run).toHaveBeenCalledOnce();
        expect(run.mock.calls[0]![0]).toMatchObject({ query: 'g', item: { id: 'go' } });
    });

    it('lets a listener take the choice over', async () => {
        const run = vi.fn();
        const { element, input, type, key } = mount([{ ...SLASH, items: [{ id: 'go', label: 'go', run }] }]);
        element.addEventListener('aparte-trigger-select', (e) => e.preventDefault());
        type('/g');
        key('Enter');
        await flush();
        expect(run).not.toHaveBeenCalled();
        expect(input.getValue()).toBe('/g');
    });

    it('says a failed command to the console and goes on', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { type, key } = mount([{ ...SLASH, items: [{ id: 'go', label: 'go', run: () => { throw new Error('no'); } }] }]);
        type('/');
        key('Enter');
        await flush();
        await flush();
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });

    it('keeps the focus in the field on a press', () => {
        const { element, type } = mount([{ ...AT, items: list('Paul') }]);
        type('@');
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        options(element)[0]!.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
    });

    it('chooses on a click', () => {
        const { element, input, type } = mount([{ ...AT, items: list('Paul') }]);
        type('@');
        (options(element)[0] as HTMLElement).click();
        expect(input.getTokens()).toHaveLength(1);
    });

    it('says what is open and which row is active on the field', () => {
        const { element, editor, type, key } = mount([{ ...AT, items: list('a', 'b') }]);
        type('@');
        expect(editor.getAttribute('role')).toBe('combobox');
        expect(editor.getAttribute('aria-activedescendant')).toBe(options(element)[0]!.id);
        expect(editor.getAttribute('aria-controls')).toBe(element.querySelector('[role="listbox"]')!.id);
        key('ArrowDown');
        expect(editor.getAttribute('aria-activedescendant')).toBe(options(element)[1]!.id);
        key('Escape');
        expect(editor.getAttribute('role')).toBe('textbox');
        expect(editor.hasAttribute('aria-activedescendant')).toBe(false);
    });

    it('groups rows while nothing is searched', () => {
        const items: AparteTriggerItem[] = [{ id: 'a', label: 'a', group: 'X' }, { id: 'b', label: 'b', group: 'Y' }, { id: 'c', label: 'c', group: 'X' }];
        const { element, type, key } = mount([{ ...AT, items }]);
        type('@');
        expect([...element.querySelectorAll('.aparte-menu__label')].map((l) => l.textContent)).toEqual(['X', 'Y']);
        expect(labels(element)).toEqual(['a', 'c', 'b']);
        key('ArrowDown');
        expect(active(element)).toBe('c');
    });

    it('draws what a row renders itself, in its own row', () => {
        const render = () => { const el = document.createElement('b'); el.textContent = 'mine'; return el; };
        const { element, type } = mount([{ ...AT, items: [{ id: 'a', label: 'a', render }] }]);
        type('@');
        expect(options(element)[0]!.querySelector('b')!.textContent).toBe('mine');
    });

    it('shows a label as text, never as markup', () => {
        const { element, type } = mount([{ ...AT, items: list('<img src=x onerror=1>') }]);
        type('@');
        expect(element.querySelector('img')).toBeNull();
    });

    describe('a list asked on demand', () => {
        it('drops a failure that a newer search overtook', async () => {
            const replies: Array<{ resolve(items: AparteTriggerItem[]): void; reject(error: unknown): void }> = [];
            const { element, type } = mount([{ ...AT, debounce: 0, items: () => new Promise((resolve, reject) => { replies.push({ resolve, reject }); }) }]);
            type('@a');
            await flush();
            type('@ab');
            await flush();
            replies[1]!.resolve(list('fresh'));
            await flush();
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            replies[0]!.reject(new Error('429'));
            await flush();
            expect(labels(element)).toEqual(['fresh']);
            expect(warn).not.toHaveBeenCalled();
            warn.mockRestore();
        });

        it('Enter while a new search loads chooses a row that matches what is typed, never one left from the search before', async () => {
            // '@' listed Alice, Bob, Carol; 'car' is typed and Enter pressed before its own list
            // arrives (the debounce, then the request). The rows on screen were the first search's,
            // and Enter took the one active: Alice, for "@car".
            const replies: Array<(items: AparteTriggerItem[]) => void> = [];
            const chosen: string[] = [];
            const { element, type, key } = mount([{ ...AT, debounce: 0, items: () => new Promise((resolve) => { replies.push(resolve); }) }]);
            element.addEventListener('aparte-trigger-select', (e) => chosen.push((e as CustomEvent<{ item: AparteTriggerItem }>).detail.item.id));
            type('@');
            await flush();
            replies[0]!(list('Alice', 'Bob', 'Carol'));
            await flush();
            expect(active(element)).toBe('Alice');
            type('@car');
            await flush();
            expect(labels(element)).toEqual(['Carol']);
            key('Enter');
            expect(chosen).toEqual(['Carol']);
        });

        it('a wrapper handing an equal declaration on every render does not restart the search on its way', async () => {
            // React writes `triggers` on every render of the app around it (a new array each time),
            // and a chat re-renders on every token of a reply. Each write aborted the request and
            // armed the debounce again, so a mention list never arrived while a reply streamed.
            vi.useFakeTimers();
            const asked: string[] = [];
            const source = (q: string) => { asked.push(q); return list(`${q}-result`); };
            const { element, type } = mount([{ ...AT, debounce: 100, items: source }]);
            type('@an');
            // A reply streams: a render every 30 ms, for longer than the debounce, and still going.
            for (let n = 0; n < 8; n++) {
                await vi.advanceTimersByTimeAsync(30);
                element.triggers = [{ ...AT, debounce: 100, items: source }];
            }
            await flush();
            expect(asked).toEqual(['an']);
            expect(labels(element)).toEqual(['an-result']);
        });

        it('asks a source handed anew once the declarations settle: another channel, another list', async () => {
            // A memoized declaration recomputed on a dependency (`[channelId]`): a new function for the
            // same search, reading another scope. It was never asked: the first channel's members
            // stayed listed, and Enter inserted one of them.
            vi.useFakeTimers();
            const { element, type } = mount([{ ...AT, debounce: 0, items: () => list('A') }]);
            type('@');
            await vi.advanceTimersByTimeAsync(0);
            await flush();
            expect(labels(element)).toEqual(['A']);
            element.triggers = [{ ...AT, debounce: 0, items: () => list('B') }];
            await vi.advanceTimersByTimeAsync(500);
            await flush();
            expect(labels(element)).toEqual(['B']);
        });

        it('a wrapper handing a new function on every render still lets the first answer arrive, then asks once', async () => {
            // An inline declaration (no memo) is a new function on every render. The answer on its way
            // arrives while the app re-renders, and the newest source is asked once, after the renders.
            vi.useFakeTimers();
            const asked: string[] = [];
            const declare = () => [{ ...AT, debounce: 100, items: (q: string) => { asked.push(q); return list(`${q}-result`); } }];
            const { element, type } = mount(declare());
            type('@an');
            for (let n = 0; n < 8; n++) {
                await vi.advanceTimersByTimeAsync(30);
                element.triggers = declare();
            }
            await flush();
            expect(asked, 'answered while the app re-rendered').toEqual(['an']);
            expect(labels(element)).toEqual(['an-result']);
            await vi.advanceTimersByTimeAsync(500);
            await flush();
            expect(asked, 'the newest source, asked once the renders stopped').toEqual(['an', 'an']);
        });

        // Renders further apart than the settle time, a source slower than they are: every render
        // re-asked, the re-ask aborted the answer on its way, and the list never arrived.
        it('a slow source, re-rendered more slowly than the settle time, still answers, and nothing on its way is aborted', async () => {
            vi.useFakeTimers();
            let asked = 0;
            let cut = 0;
            let declared = 0;
            const from: number[] = [];
            const declare = () => { const n = declared++; return [{
                ...AT, debounce: 150,
                items: (_q: string, { signal }: { signal: AbortSignal }) => {
                    asked += 1;
                    from.push(n);
                    let answered = false;
                    signal.addEventListener('abort', () => { if (!answered) cut += 1; });
                    return new Promise<AparteTriggerItem[]>((resolve) => setTimeout(() => { answered = true; resolve(list('Ann')); }, 400));
                },
            }]; };
            const { element, type } = mount(declare());
            type('@an');
            let arrived = false;
            for (let n = 0; n < 10; n++) {
                await vi.advanceTimersByTimeAsync(300);
                element.triggers = declare();
                if (labels(element).includes('Ann')) arrived = true;
            }
            expect(arrived, 'the list arrived while the app re-rendered').toBe(true);
            expect(cut, 'no answer on its way was aborted').toBe(0);
            expect(asked, 'one question at a time, not one per render').toBeLessThan(10);
            // The renders stopped: the source declared last is asked, once the answer on its way is in.
            await vi.advanceTimersByTimeAsync(2000);
            expect(from.at(-1)).toBe(declared - 1);
        });

        it('a source handed anew while the answer is on its way is asked once that answer is in', async () => {
            vi.useFakeTimers();
            const from: string[] = [];
            const slow = (name: string) => [{
                ...AT, debounce: 150,
                items: () => { from.push(name); return new Promise<AparteTriggerItem[]>((resolve) => setTimeout(() => resolve(list(`an-${name}`)), 400)); },
            }];
            const { element, type } = mount(slow('first'));
            type('@an');
            await vi.advanceTimersByTimeAsync(200);
            // The first question left at 150 ms and answers at 550: another channel's source comes now.
            element.triggers = slow('second');
            await vi.advanceTimersByTimeAsync(400);
            expect(labels(element), 'the answer on its way arrived').toEqual(['an-first']);
            await vi.advanceTimersByTimeAsync(1000);
            expect(from).toEqual(['first', 'second']);
            expect(labels(element)).toEqual(['an-second']);
        });

        it('holds Enter while the list is on its way', async () => {
            const send = vi.fn();
            const { composer, type, key } = mount([{ ...AT, debounce: 0, items: () => new Promise(() => {}) }]);
            composer.addEventListener('aparte-send', send);
            type('@a');
            await flush();
            expect(key('Enter').defaultPrevented).toBe(true);
            expect(send).not.toHaveBeenCalled();
        });

        it('stays within maxItems', async () => {
            const { element, type } = mount([{ ...AT, debounce: 0, maxItems: 1, items: () => list('one', 'two') }]);
            type('@a');
            await flush();
            expect(labels(element)).toEqual(['one']);
        });

        it('takes a submenu with it when its list is drawn again', async () => {
            vi.useFakeTimers();
            const { element, type, key } = mount([{ ...AT, debounce: 100, items: (q) => (q ? list('result') : [{ id: 'a', label: 'A', children: list('x') }]) }]);
            type('@');
            await vi.advanceTimersByTimeAsync(0);
            type('@a');
            key('ArrowRight');
            expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(2);
            await vi.advanceTimersByTimeAsync(120);
            expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(1);
            expect(labels(element)).toEqual(['result']);
        });

        it('is asked after the pause, once for several keystrokes', async () => {
            vi.useFakeTimers();
            const source = vi.fn((q: string) => list(`result ${q}`));
            const { element, type } = mount([{ ...AT, items: source }]);
            type('@a');
            type('@ab');
            expect(source).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(160);
            expect(source).toHaveBeenCalledOnce();
            expect(source.mock.calls[0]![0]).toBe('ab');
            expect(labels(element)).toEqual(['result ab']);
        });

        it('says it is loading', async () => {
            let release: (items: AparteTriggerItem[]) => void = () => {};
            const { element, type } = mount([{ ...AT, debounce: 0, items: () => new Promise((r) => { release = r; }) }]);
            type('@');
            await flush();
            expect(element.querySelector('.aparte-menu__status')).not.toBeNull();
            release(list('a'));
            await flush();
            expect(element.querySelector('.aparte-menu__status')).toBeNull();
            expect(labels(element)).toEqual(['a']);
        });

        it('drops a reply that a newer search has overtaken', async () => {
            const replies: Array<(items: AparteTriggerItem[]) => void> = [];
            const signals: AbortSignal[] = [];
            const source = (_q: string, { signal }: { signal: AbortSignal }) => {
                signals.push(signal);
                return new Promise<AparteTriggerItem[]>((r) => replies.push(r));
            };
            const { element, type } = mount([{ ...AT, debounce: 0, items: source }]);
            type('@a');
            await new Promise((r) => setTimeout(r, 0));
            type('@ab');
            await new Promise((r) => setTimeout(r, 0));
            expect(signals[0]!.aborted).toBe(true);
            replies[1]!(list('new'));
            await flush();
            replies[0]!(list('old'));
            await flush();
            expect(labels(element)).toEqual(['new']);
        });

        it('says when it found nothing', async () => {
            const { element, type } = mount([{ ...AT, debounce: 0, items: async () => [] }]);
            type('@');
            await flush();
            expect(element.querySelector('.aparte-menu__status')!.textContent).toBe('No results');
        });

        it('offers to try again after a failure, and does', async () => {
            const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
            let fails = true;
            const source = async () => {
                if (fails) throw new Error('down');
                return list('back');
            };
            const { element, type, key } = mount([{ ...AT, debounce: 0, items: source }]);
            type('@');
            await flush();
            expect(element.querySelector('.aparte-menu__status')!.textContent).toBe('This list could not be loaded');
            expect(labels(element)).toEqual(['Retry']);
            fails = false;
            key('Enter');
            await flush();
            expect(labels(element)).toEqual(['back']);
            spy.mockRestore();
        });
    });

    describe('a submenu', () => {
        const tree: AparteTriggerItem[] = [
            { id: 'p', label: 'Parent', children: [{ id: 'a', label: 'Child A', insert: 'A!' }, { id: 'b', label: 'Child B' }] },
            { id: 'q', label: 'Other' },
        ];
        const panels = (el: HTMLElement) => el.querySelectorAll('[role="listbox"]').length;

        it('opens on the arrow and on Enter, and shows that it can', () => {
            const { element, type, key } = mount([{ ...AT, items: tree }]);
            type('@');
            expect(options(element)[0]!.getAttribute('aria-haspopup')).toBe('listbox');
            expect(element.querySelector('.aparte-menu__chevron')).not.toBeNull();
            key('ArrowRight');
            expect(panels(element)).toBe(2);
            // An option has no `aria-expanded`: the field says which list it is in now.
            expect(element.querySelectorAll('[role="option"][aria-expanded]')).toHaveLength(0);
            key('ArrowLeft');
            expect(panels(element)).toBe(1);
            key('Enter');
            expect(panels(element)).toBe(2);
        });

        it('opens under a finger too, which no pointer came before: the row tapped is the chosen one, and the way back leads to it', () => {
            const { element, type, key } = mount([{ ...AT, items: [...tree].reverse() }]);
            type('@');
            (options(element)[1] as HTMLElement).click();
            const panels = [...element.querySelectorAll<HTMLElement>('[role="listbox"]')];
            expect(panels).toHaveLength(2);
            expect(active(panels[0]!)).toBe('Parent');
            key('ArrowLeft');
            key('ArrowRight');
            expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(2);
        });

        it('chooses in the submenu', () => {
            const { input, type, key } = mount([{ ...AT, items: tree }]);
            type('@');
            key('ArrowRight');
            key('Enter');
            expect(input.getValue()).toBe('A!');
        });

        it('leaves the caret alone when there is nowhere to go', () => {
            const { type, key } = mount([{ ...AT, items: tree }]);
            type('@');
            expect(key('ArrowLeft').defaultPrevented).toBe(false);
        });

        it('climbs back with Backspace on an empty search', () => {
            const { element, type, key } = mount([{ ...AT, items: tree }]);
            type('@');
            key('ArrowRight');
            expect(key('Backspace').defaultPrevented).toBe(true);
            expect(panels(element)).toBe(1);
        });

        it('reverses the arrows in right to left', () => {
            const { element, type, key } = mount([{ ...AT, items: tree }]);
            element.style.direction = 'rtl';
            type('@');
            key('ArrowLeft');
            expect(panels(element)).toBe(2);
            key('ArrowRight');
            expect(panels(element)).toBe(1);
        });

        it('asks a function once it opens', async () => {
            const children = vi.fn(async () => list('Deep'));
            const { element, type, key } = mount([{ ...AT, items: [{ id: 'p', label: 'P', children }] }]);
            type('@');
            expect(children).not.toHaveBeenCalled();
            key('ArrowRight');
            await flush();
            expect(children).toHaveBeenCalledOnce();
            expect(labels(element)).toContain('Deep');
        });

        it('goes to any depth', () => {
            const deep: AparteTriggerItem[] = [{ id: '1', label: '1', children: [{ id: '2', label: '2', children: [{ id: '3', label: '3', insert: 'three' }] }] }];
            const { input, type, key } = mount([{ ...AT, items: deep }]);
            type('@');
            key('ArrowRight');
            key('ArrowRight');
            key('Enter');
            expect(input.getValue()).toBe('three');
        });

        it('takes the place of its parent on a phone, with a way back', () => {
            const original = window.matchMedia;
            window.matchMedia = ((q: string) => ({ matches: q.includes('max-width') })) as never;
            try {
                const { element, type, key } = mount([{ ...AT, items: tree }]);
                type('@');
                key('Enter');
                const panel = element.querySelectorAll<HTMLElement>('[role="listbox"]');
                expect(panel[0]!.hidden).toBe(true);
                expect(active(panel[1]!)).toBe('Child A');
                key('ArrowUp');
                expect(active(panel[1]!)).toBe('Back');
                key('Enter');
                expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(1);
            } finally {
                window.matchMedia = original;
            }
        });
    });

    describe('with commands from plugins', () => {
        const commandsMount = (more: Partial<AparteTrigger> = {}) => mount([{ ...SLASH, commands: true, ...more }]);

        it('draws nothing and fails on nothing when no plugin answers', () => {
            const { element, type } = commandsMount();
            type('/');
            expect(element.isOpen).toBe(false);
        });

        it('lists what the built-ins answer, and only what can act', () => {
            disposers.push(setupCommands({ onNew: () => {} }));
            const { element, type } = commandsMount();
            type('/');
            expect(labels(element)).toEqual(['/new']);
        });

        it('stops answering once disposed', () => {
            setupCommands()();
            const { element, type } = commandsMount();
            type('/');
            expect(element.isOpen).toBe(false);
        });

        it('leaves out what an app excludes', () => {
            disposers.push(setupCommands({ onNew: () => {} }));
            const { element, type } = commandsMount({ commands: { exclude: ['new'] } });
            type('/');
            expect(element.isOpen).toBe(false);
        });

        it('sets a list of the app before the commands, and an id it reuses replaces the command', () => {
            disposers.push(setupCommands({ onNew: () => {} }));
            const { element, type } = commandsMount({ items: [{ id: 'new', label: 'Mine' }, { id: 'x', label: 'Extra' }] });
            type('/');
            expect(labels(element)).toEqual(['Mine', 'Extra']);
        });

        it('collects for its own config', () => {
            const other = new AparteConfig();
            disposers.push(setupCommands({}, other));
            const { element, type } = commandsMount();
            type('/');
            expect(element.isOpen).toBe(false);
            expect(aparteGlobalConfig).not.toBe(other);
        });
    });

    describe('the built-in commands', () => {
        function chat(messages: unknown[] = [], options: Parameters<typeof setupCommands>[0] = {}) {
            const host = document.createElement('aparte-chat-viewport') as unknown as HTMLElement & { getMessages(): unknown[]; clearAll(): void };
            host.id = 'v1';
            host.getMessages = () => messages;
            host.clearAll = vi.fn();
            document.body.appendChild(host);
            disposers.push(setupCommands(options));
            const parts = mount([{ ...SLASH, commands: true }]);
            parts.composer.setAttribute('target', 'v1');
            return { ...parts, host };
        }
        const answer = { id: 'a1', role: 'assistant', content: 'hello there' };
        const row = (element: HTMLElement) => options(element).map((o) => o.querySelector('.aparte-menu__body')!.firstChild!.textContent);

        it('/new empties this chat', async () => {
            const { type, key, host } = chat([answer]);
            type('/new');
            key('Enter');
            await flush();
            expect(host.clearAll).toHaveBeenCalledOnce();
        });

        it('/new stops a reply on its way before emptying the chat', async () => {
            const { composer, type, key, host } = chat([answer]);
            window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: {} }));
            const cancel = vi.spyOn(composer, 'cancel').mockImplementation(() => {});
            type('/new');
            key('Enter');
            await flush();
            expect(cancel).toHaveBeenCalledOnce();
            expect(host.clearAll).toHaveBeenCalledOnce();
        });

        it('/new starts a conversation when it has somewhere to', async () => {
            const onNew = vi.fn();
            const { type, key, host } = chat([answer], { onNew });
            type('/new');
            key('Enter');
            await flush();
            expect(onNew).toHaveBeenCalledOnce();
            expect(host.clearAll).not.toHaveBeenCalled();
        });

        it('does not offer /new in a chat a framework draws, until told how', () => {
            const { element, type, host } = chat([answer], { exclude: ['retry', 'copy'] });
            host.setAttribute('framework-managed', '');
            type('/');
            expect(element.isOpen).toBe(false);
        });

        it('lists /retry and /copy once there is an answer', () => {
            const { element, type } = chat([answer]);
            type('/');
            expect(row(element)).toEqual(['/new', '/retry', '/copy']);
        });

        it('/retry names the last answer', async () => {
            const { type, key } = chat([answer]);
            const heard = vi.fn();
            window.addEventListener('aparte-retry', heard, { once: true });
            type('/retry');
            key('Enter');
            await flush();
            expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ messageId: 'a1', targetId: 'v1' });
        });

        it("/retry names the AI's last answer, past a notice and an advisor's message", async () => {
            const { type, key } = chat([
                answer,
                { id: 'n1', role: 'assistant', kind: 'notice', content: 'Marie joined the conversation' },
                { id: 'h1', role: 'assistant', author: { name: 'Marie', type: 'human' }, content: 'Marie here.' },
            ]);
            const heard = vi.fn();
            window.addEventListener('aparte-retry', heard, { once: true });
            type('/retry');
            key('Enter');
            await flush();
            expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ messageId: 'a1', targetId: 'v1' });
        });

        it('/copy copies the text of the reply and says so', async () => {
            const writeText = vi.fn(async () => {});
            Object.assign(navigator, { clipboard: { writeText } });
            Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
            const reply = { id: 'a2', role: 'assistant', segments: [{ id: 's', type: 'thinking', content: 'no' }, { id: 't', type: 'text', content: 'yes' }] };
            const { element, type, key } = chat([reply]);
            type('/copy');
            key('Enter');
            await vi.waitFor(() => expect(element.querySelector('[role="status"]')).not.toBeNull());
            expect(writeText).toHaveBeenCalledWith('yes');
        });

        it('/stop is there during a reply, and stops it', async () => {
            const { composer, type, key } = chat([answer]);
            window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: {} }));
            const cancel = vi.spyOn(composer, 'cancel').mockImplementation(() => {});
            type('/stop');
            key('Enter');
            await flush();
            expect(cancel).toHaveBeenCalledOnce();
        });

        describe('a reply that starts or ends while the list is open', () => {
            const starts = () => window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: {} }));
            const ends = () => window.dispatchEvent(new CustomEvent('aparte-message-done', { detail: {} }));
            const on = (element: HTMLElement) => element.querySelector('[aria-selected="true"] .aparte-menu__body')?.firstChild?.textContent;

            it('ends: /retry takes the place of /stop, and one stays on the row one was on', () => {
                const { element, type, key } = chat([answer]);
                starts();
                type('/');
                expect(row(element)).toEqual(['/new', '/stop', '/copy']);
                key('ArrowUp');
                expect(on(element)).toBe('/copy');
                ends();
                expect(row(element)).toEqual(['/new', '/retry', '/copy']);
                expect(on(element)).toBe('/copy');
            });

            it('starts: /stop takes the place of /retry', () => {
                const { element, type } = chat([answer]);
                type('/');
                starts();
                expect(row(element)).toEqual(['/new', '/stop', '/copy']);
            });

            it('ends while one is on /stop: Enter is still /stop, never the row that took its place', async () => {
                const { composer, element, type, key, host } = chat([answer]);
                const cancel = vi.spyOn(composer, 'cancel').mockImplementation(() => {});
                const retried = vi.fn();
                window.addEventListener('aparte-retry', retried, { once: true });
                starts();
                type('/');
                key('ArrowDown');
                ends();
                expect(on(element)).toBe('/stop');
                key('Enter');
                await flush();
                expect(cancel).toHaveBeenCalledOnce();
                expect(retried).not.toHaveBeenCalled();
                expect(host.clearAll).not.toHaveBeenCalled();
                window.removeEventListener('aparte-retry', retried);
            });

            it('ends while one is on /stop: the next key reads the commands again', () => {
                const { element, type, key } = chat([answer]);
                starts();
                type('/');
                key('ArrowDown');
                ends();
                type('/ret');
                expect(row(element)).toEqual(['/retry']);
                type('/');
                expect(row(element)).toEqual(['/new', '/retry', '/copy']);
            });

            it('ends under a question that took the place of the field: no list opens over it', () => {
                const { composer, element, type } = chat([answer]);
                starts();
                type('/ret');
                composer.setAttribute('data-panel-active', '');
                ends();
                expect(element.isOpen).toBe(false);
            });

            it('ends once /retry is typed: it is there', () => {
                const { element, type } = chat([answer]);
                starts();
                type('/ret');
                expect(element.isOpen).toBe(false);
                ends();
                expect(row(element)).toEqual(['/retry']);
            });

            it('asks a list of the app\'s nothing more', () => {
                const { composer, element, type } = mount([{ ...SLASH, items: vi.fn(() => [{ id: 'mine', label: 'Mine' }]) }]);
                type('/');
                const items = (element as unknown as AparteTriggers).triggers[0]!.items;
                expect(items).toHaveBeenCalledOnce();
                starts();
                ends();
                expect(composer.streaming).toBe(false);
                expect(items).toHaveBeenCalledOnce();
            });
        });

        it('leaves out what it was told to', () => {
            const { element, type } = chat([answer], { exclude: ['retry', 'copy'] });
            type('/');
            expect(row(element)).toEqual(['/new']);
        });
    });

    it('says a sentence beside the composer, for a few seconds', async () => {
        const run = (context: { notify(text: string): void }) => context.notify('Nothing to do');
        const { element, type, key } = mount([{ ...SLASH, items: [{ id: 'go', label: 'go', run }] }]);
        vi.useFakeTimers();
        type('/');
        key('Enter');
        await vi.advanceTimersByTimeAsync(0);
        expect(element.querySelector('[role="status"]')!.textContent).toBe('Nothing to do');
        await vi.advanceTimersByTimeAsync(5000);
        expect(element.querySelector('[role="status"]')).toBeNull();
    });

    it('opens a submenu when the pointer rests on its row, not when it passes', () => {
        vi.useFakeTimers();
        const tree: AparteTriggerItem[] = [{ id: 'p', label: 'Parent', children: list('Child') }, { id: 'q', label: 'Other' }];
        const { element, type } = mount([{ ...AT, items: tree }]);
        type('@');
        const [parent, other] = options(element);
        parent!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
        other!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
        vi.advanceTimersByTime(200);
        expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(1);
        parent!.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
        vi.advanceTimersByTime(200);
        expect(element.querySelectorAll('[role="listbox"]')).toHaveLength(2);
    });

    it('warns when placed outside a composer', () => {
        const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        document.body.appendChild(document.createElement('aparte-triggers'));
        expect(spy).toHaveBeenCalled();
        spy.mockRestore();
    });

    it('stops listening once removed', () => {
        const { element, composer, type } = mount([{ ...AT, items: list('Paul') }]);
        element.remove();
        type('@');
        expect(composer.querySelector('[role="listbox"]')).toBeNull();
    });
});
