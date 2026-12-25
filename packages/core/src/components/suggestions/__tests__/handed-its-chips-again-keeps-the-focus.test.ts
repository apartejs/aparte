/**
 * A wrapper hands the chips again on every render of the app around it, often as the very array
 * the element holds. The chip the keyboard is on stays focused, and the row keeps its scroll.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../../../index.js';
import type { AparteSuggestions } from '../aparte-suggestions.js';
import { mountedRoles } from '../../../kit.js';
import { nothingLeft } from '../../../__tests__/role-hooks.js';
import { turn } from '../../../roles/__tests__/fake-kit.js';

afterEach(() => {
    document.body.replaceChildren();
});

function mount(suggestions: string[]): AparteSuggestions {
    const el = document.createElement('aparte-suggestions') as AparteSuggestions;
    document.body.append(el);
    el.suggestions = suggestions;
    return el;
}

const chips = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.aparte-suggestion button')];

describe('chips handed again', () => {
    it('keep the focus on the chip it was on, given the same array', () => {
        const list = ['Plan a trip', 'Write a haiku', 'Explain a bug'];
        const el = mount(list);
        chips(el)[1]!.focus();
        expect(document.activeElement).toBe(chips(el)[1]);
        el.suggestions = list;
        expect(document.activeElement).toBe(chips(el)[1]);
    });

    it('keep the focus on the same chip given an equal new array, and draw a mutated one', () => {
        const list = ['Plan a trip', 'Write a haiku'];
        const el = mount(list);
        chips(el)[1]!.focus();
        el.suggestions = ['Plan a trip', 'Write a haiku'];
        expect(document.activeElement).toBe(chips(el)[1]);
        list.push('Explain a bug');
        el.suggestions = list;
        expect(chips(el).map((c) => c.textContent)).toEqual(['Plan a trip', 'Write a haiku', 'Explain a bug']);
        expect(document.activeElement?.textContent).toBe('Write a haiku');
    });

    it('keep the row where it was scrolled', () => {
        const el = mount(['a', 'b', 'c']);
        const row = el.querySelector<HTMLElement>('.aparte-suggestions')!;
        row.scrollLeft = 40;
        el.suggestions = ['a', 'b', 'c'];
        expect(el.querySelector<HTMLElement>('.aparte-suggestions')!.scrollLeft).toBe(row.scrollLeft);
    });

    it('five, then two, then none: what left gave its place back, and the focus stays in the row', async () => {
        const el = mount(['a', 'b', 'c', 'd', 'e']);
        const before = mountedRoles().live;
        chips(el)[4]!.focus();
        el.suggestions = ['a', 'b'];
        expect(mountedRoles().live).toBe(before - 3);
        expect(chips(el)).toContain(document.activeElement);
        el.suggestions = [];
        expect(mountedRoles().live).toBe(before - 5);
        expect(el.children).toHaveLength(0);
        el.suggestions = ['f'];
        expect(chips(el).map((c) => c.textContent)).toEqual(['f']);
        el.remove();
        await turn(150);
        nothingLeft();
        document.body.append(el);
        expect(chips(el).map((c) => c.textContent)).toEqual(['f']);
    });

    it('are drawn again where something emptied the element, and in a copy of it', () => {
        const el = mount(['a', 'b']);
        el.replaceChildren();
        el.suggestions = ['c'];
        expect(chips(el).map((c) => c.textContent)).toEqual(['c']);
        const copy = el.cloneNode(true) as AparteSuggestions;
        document.body.append(copy);
        copy.suggestions = ['d', 'e'];
        expect(chips(copy).map((c) => c.textContent)).toEqual(['d', 'e']);
        nothingLeft();
    });

    it('each sends its own words, whatever was at its place before', () => {
        const el = mount(['a', 'b']);
        const said: string[] = [];
        el.addEventListener('aparte-suggestion', (e) => { said.push(e.detail.prompt); e.preventDefault(); });
        el.suggestions = ['c', 'd', 'e'];
        chips(el)[0]!.click();
        el.querySelectorAll<HTMLElement>('.aparte-suggestion')[2]!.click();
        expect(said, 'on the chip, or by a script on what wears its class').toEqual(['c', 'e']);
    });
});
