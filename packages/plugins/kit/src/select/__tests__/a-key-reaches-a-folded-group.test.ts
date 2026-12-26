// @vitest-environment jsdom
/**
 * A folded group opens with the keyboard too, and only when somebody opens it.
 *
 * With two providers their models start folded, and a fold only opened on a press of its heading:
 * the arrows had nowhere to go, so no model could be picked without a mouse. Nothing said so,
 * because a click anywhere on the page, the list closed, showed every folded option again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { setupAparteKit, type AparteOptgroup, type AparteSelect } from '../../index.js';

setupAparteKit();
afterEach(() => document.body.replaceChildren());

const group = (label: string, values: string[]) => `<aparte-optgroup label="${label}" collapsible collapsed>${values.map((v) => `<aparte-option value="${v}">${v}</aparte-option>`).join('')}</aparte-optgroup>`;

function show(value: string, attributes = '') {
    document.body.innerHTML = `<aparte-select value="${value}" ${attributes}>${group('Ollama', ['llama', 'qwen'])}${group('OpenRouter', ['luna', 'sol'])}</aparte-select><p>elsewhere</p>`;
    const el = document.querySelector<AparteSelect>('aparte-select')!;
    const trigger = el.querySelector<HTMLElement>('.aparte-select-trigger')!;
    const opened: string[] = [];
    el.addEventListener('aparte-optgroup-toggle', (e) => opened.push(e.detail.label));
    return {
        el, opened,
        press(...keys: string[]) { for (const key of keys) (el.querySelector<HTMLElement>('.aparte-select-search') ?? trigger).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); },
        open() { trigger.focus(); trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); },
        type(text: string) { const field = el.querySelector<HTMLInputElement>('.aparte-select-search')!; field.value = text; field.dispatchEvent(new Event('input', { bubbles: true })); },
        seen: () => [...el.querySelectorAll<HTMLElement>('aparte-option')].filter((o) => o.style.display !== 'none').map((o) => o.getAttribute('value')),
        active: () => el.querySelector('aparte-option[data-active]')?.getAttribute('value') ?? null,
        folded: () => [...el.querySelectorAll<AparteOptgroup>('aparte-optgroup')].map((g) => g.collapsed),
    };
}

describe('a list whose groups are folded', () => {
    it('opens on the group of the option in use, and says it opened it', () => {
        const list = show('luna');
        list.open();
        expect([list.seen(), list.active(), list.opened, list.folded()]).toEqual([['luna', 'sol'], 'luna', ['OpenRouter'], [true, false]]);
    });

    it('is placed at the height it has once that group is open', () => {
        const list = show('luna');
        const dropdown = list.el.querySelector<HTMLElement>('.aparte-select-dropdown')!;
        Object.defineProperty(dropdown, 'offsetHeight', { get: () => 40 + 80 * list.seen().length });
        const at = window.innerHeight - 100; // room for the two headings below, and for nothing more
        list.el.querySelector<HTMLElement>('.aparte-select-trigger')!.getBoundingClientRect = () => new DOMRect(0, at - 20, 200, 20);
        list.open();
        expect([list.el.getAttribute('position'), dropdown.style.top]).toEqual(['top', '']);
    });

    it('opens the others when an arrow has nowhere left to go, and goes on from where it was', () => {
        const list = show('luna');
        list.open();
        list.press('ArrowUp');
        expect([list.seen(), list.active(), list.opened]).toEqual([['llama', 'qwen', 'luna', 'sol'], 'qwen', ['OpenRouter', 'Ollama']]);
        list.press('Enter');
        expect(list.el.value).toBe('qwen');
    });

    it('is picked from with the keyboard alone when nothing is chosen yet', () => {
        const list = show('');
        list.open();
        expect(list.seen()).toEqual([]);
        list.press('ArrowDown', 'ArrowDown', 'Enter');
        expect(list.el.value).toBe('qwen');
    });

    it('stays folded after a click elsewhere on the page, which closes nothing and says nothing', () => {
        const list = show('');
        const heard: string[] = [];
        list.el.addEventListener('aparte-select-close', () => heard.push('close'));
        document.querySelector('p')!.click();
        expect([list.seen(), heard]).toEqual([[], []]);
    });

    it('is folded again once a search is cleared or left', () => {
        const list = show('', 'searchable');
        list.open();
        list.type('lu');
        expect(list.seen()).toEqual(['luna']);
        list.press('ArrowDown');
        expect(list.seen(), 'an arrow past the last match adds nothing to what was asked').toEqual(['luna']);
        list.type('');
        expect(list.seen()).toEqual([]);
        list.type('lu');
        list.press('Escape');
        expect(list.seen()).toEqual([]);
    });
});

describe('Enter takes the option that is lit', () => {
    it('after a group above it was opened by hand', () => {
        const list = show('luna');
        list.open();
        list.el.querySelector<HTMLElement>('.aparte-optgroup-header')!.click();
        list.press('ArrowDown', 'Enter');
        expect(list.el.value).toBe('sol');
    });

    it('after the list came back with more in it', async () => {
        const list = show('luna');
        list.open();
        list.press('ArrowDown');
        const open = (label: string, values: string[]) => group(label, values).replace(' collapsed', '');
        list.el.querySelector('.aparte-select-options')!.innerHTML = open('Ollama', ['llama', 'qwen', 'gemma']) + open('OpenRouter', ['luna', 'terra', 'sol']);
        await Promise.resolve();
        expect(list.active()).toBe('sol');
        list.press('Enter');
        expect(list.el.value).toBe('sol');
    });
});
