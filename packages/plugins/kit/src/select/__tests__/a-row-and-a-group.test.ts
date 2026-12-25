// @vitest-environment jsdom
/** A row of the list and a group of rows: what each says of itself, and what a press on a group's header does. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APARTE_DEFAULT_LOCALE, aparteGlobalConfig } from '@aparte/core/headless';
import { setupAparteKit, type AparteOptgroup, type AparteOption } from '../../index.js';

setupAparteKit();

let over = new AbortController();
afterEach(() => { over.abort(); over = new AbortController(); document.body.replaceChildren(); aparteGlobalConfig.setLocale(APARTE_DEFAULT_LOCALE); });

function show<E extends HTMLElement>(html: string): E {
    document.body.innerHTML = html;
    return document.body.firstElementChild as E;
}

describe('<aparte-option>', () => {
    it('has a dot for its status, one at a time, that its label and a screen reader leave out', () => {
        const row = show<AparteOption>('<aparte-option value="llama" data-status="cached">Llama 3</aparte-option>');
        const dots = () => [...row.querySelectorAll('.aparte-status-dot')].map((dot) => [dot.getAttribute('data-status'), dot.getAttribute('aria-hidden')]);
        expect(dots()).toEqual([['cached', 'true']]);
        expect(row.label).toBe('Llama 3');
        row.setAttribute('data-status', 'ready');
        expect(dots()).toEqual([['ready', 'true']]);
        row.removeAttribute('data-status');
        expect(dots()).toEqual([]);
    });

    it('is its text when it has no value, and its value when it has no text', () => {
        const row = show<AparteOption>('<aparte-option> Llama 3 </aparte-option>');
        expect([row.value, row.label]).toEqual(['Llama 3', 'Llama 3']);
        row.value = 'llama';
        expect(row.getAttribute('value')).toBe('llama');
        row.textContent = '';
        expect(row.label).toBe('llama');
    });

    it('says it is disabled, or selected, from its properties too', () => {
        const row = show<AparteOption>('<aparte-option value="llama">Llama 3</aparte-option>');
        const said = () => [row.disabled, row.getAttribute('aria-disabled'), row.selected, row.getAttribute('aria-selected')];
        expect(said()).toEqual([false, null, false, 'false']);
        row.disabled = true;
        row.selected = true;
        expect(said()).toEqual([true, 'true', true, 'true']);
        row.disabled = false;
        row.selected = false;
        expect(said()).toEqual([false, 'false', false, 'false']);
    });
});

describe('<aparte-optgroup>', () => {
    const ROWS = '<aparte-option value="a">A</aparte-option><aparte-option value="b">B</aparte-option>';
    const hidden = (group: HTMLElement) => [...group.querySelectorAll<HTMLElement>('aparte-option')].map((row) => row.style.display === 'none');

    it('folds and unfolds on a press of its header, and says which way it went once it has', () => {
        const group = show<AparteOptgroup>(`<aparte-optgroup label="Ollama" collapsible collapsed>${ROWS}</aparte-optgroup>`);
        const heard: unknown[] = [], above = vi.fn(), { signal } = over;
        document.body.addEventListener('aparte-optgroup-toggle', (event) => heard.push([event.detail, hidden(group)]), { signal });
        document.body.addEventListener('click', above, { signal });
        expect(hidden(group)).toEqual([true, true]);
        const header = group.querySelector<HTMLElement>('.aparte-optgroup-header')!;
        header.click();
        expect([group.collapsed, hidden(group)]).toEqual([false, [false, false]]);
        header.click();
        expect(heard).toEqual([[{ label: 'Ollama', collapsed: false }, [false, false]], [{ label: 'Ollama', collapsed: true }, [true, true]]]);
        expect(above, 'the press is the header\'s: the list around it does not close').not.toHaveBeenCalled();
    });

    it('names itself by its label, as text, and has no chevron unless it folds', () => {
        const group = show<AparteOptgroup>(`<aparte-optgroup>${ROWS}</aparte-optgroup>`);
        expect(group.querySelector('.aparte-optgroup-header')).toBeNull();
        group.label = '<img src=x onerror=alert(1)>';
        const name = document.getElementById(group.getAttribute('aria-labelledby')!)!;
        expect([name.textContent, group.querySelector('img'), group.querySelector('.aparte-optgroup-chevron')]).toEqual([group.label, null, null]);
    });

    it('shows that it loads in the words of the locale, once, beside the rows it has', () => {
        aparteGlobalConfig.setLocale({ ...APARTE_DEFAULT_LOCALE, loading: 'Chargement' });
        const group = show<AparteOptgroup>(`<aparte-optgroup label="Ollama">${ROWS}</aparte-optgroup>`);
        const loaders = () => [...group.querySelectorAll('.aparte-optgroup-loader')].map((one) => one.textContent!.trim());
        expect([group.loading, loaders()]).toEqual([false, []]);
        group.loading = true;
        group.collapsible = true;
        expect([group.loading, group.collapsible, loaders(), hidden(group)]).toEqual([true, true, ['Chargement'], [false, false]]);
        group.loading = false;
        expect(loaders()).toEqual([]);
    });
});
