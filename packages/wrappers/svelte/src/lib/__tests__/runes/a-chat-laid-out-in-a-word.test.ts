/**
 * `composerLayout`, the order of the parts of the message box, and `messageLayout`, how the messages
 * stand. The same test in the four wrappers.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { registerAllComponents } from '@aparte/core';
import SnippetsHost from './SnippetsHost.svelte';
import ToolbarHost from './ToolbarHost.svelte';

registerAllComponents();
afterEach(cleanup);

/** The parts of the box in the order the DOM has them, those of the row in brackets, what is under the box after a slash. */
const order = (container: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '');
    const shell = container.querySelector('.aparte-composer-shell')!;
    const inside = [...shell.children].map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : name(el)));
    // What stands under the box, after it.
    return [...inside, ...[...shell.parentElement!.querySelectorAll(':scope > .aparte-composer-shell ~ *')].map((el) => `/ ${name(el)}`)].join(' ');
};
const editor = (container: Element) => container.querySelector<HTMLElement>('.aparte-ci-editor')!;

describe('the messages', () => {
    it('are laid out by the word on the root, and by none when nothing is said', async () => {
        const { container, rerender } = render(ToolbarHost, { messageLayout: 'log' });
        const root = container.querySelector('[data-aparte-chat]')!;
        expect(root.getAttribute('message-layout')).toBe('log');
        await rerender({ messageLayout: 'bubbles' });
        expect(root.getAttribute('message-layout')).toBe('bubbles');
        await rerender({ messageLayout: undefined });
        expect(root.hasAttribute('message-layout')).toBe(false);
    });
});

describe('the message box', () => {
    it('is one line with no toolbar, and the text over its row with one', () => {
        expect(order(render(ToolbarHost, { attachments: true }).container)).toBe('attachments [add-attachment input send]');
        cleanup();
        expect(order(render(ToolbarHost, { attachments: true, bar: true }).container)).toBe('attachments input [add-attachment toolbar send]');
    });

    it('takes the layout it is given, and says it on the root', () => {
        const { container } = render(ToolbarHost, { bar: true, composerLayout: 'inline' });
        expect(order(container)).toBe('[input toolbar send]');
        expect(container.querySelector('[data-aparte-chat]')!.getAttribute('composer-layout')).toBe('inline');
        cleanup();
        expect(order(render(ToolbarHost, { composerLayout: 'stacked' }).container)).toBe('input [send]');
        cleanup();
        expect(order(render(ToolbarHost, { attachments: true, bar: true, composerLayout: 'under' }).container)).toBe('attachments [add-attachment input send] / toolbar');
        cleanup();
        expect(order(render(ToolbarHost, { attachments: true, bar: true, composerLayout: 'dock' }).container)).toBe('attachments input [add-attachment toolbar send]');
    });

    it('keeps what is typed when the layout changes', async () => {
        const { container, rerender } = render(ToolbarHost, { bar: true });
        editor(container).textContent = 'Two words';
        editor(container).dispatchEvent(new Event('input', { bubbles: true }));
        for (const [composerLayout, parts] of [['under', '[input send] / toolbar'], ['dock', 'input [toolbar send]']] as const) {
            await rerender({ bar: true, composerLayout });
            expect(order(container)).toBe(parts);
            expect(editor(container).textContent).toBe('Two words');
        }
    });

    it('keeps what is typed, and the focus, when a toolbar comes and goes', async () => {
        const { container, rerender } = render(ToolbarHost);
        editor(container).textContent = 'Two words';
        editor(container).dispatchEvent(new Event('input', { bubbles: true }));
        editor(container).focus();
        await rerender({ bar: true });
        expect(order(container)).toBe('input [toolbar send]');
        expect(editor(container).textContent).toBe('Two words');
        expect(document.activeElement).toBe(editor(container));
        await rerender({ bar: false });
        expect(editor(container).textContent).toBe('Two words');
        expect((container.querySelector('aparte-composer') as unknown as { value: string }).value).toBe('Two words');
    });

    it('has what is above it in a box on its edges, and no box for nothing', () => {
        expect(render(SnippetsHost).container.querySelector('.aparte-above-composer > .banner')?.textContent).toBe('banner');
        cleanup();
        expect(render(ToolbarHost).container.querySelector('.aparte-above-composer')).toBeNull();
    });
});
