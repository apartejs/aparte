/**
 * `composerLayout`: the order of the parts of the message box. The same test in the four wrappers.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(cleanup);

/** The parts of the box in the order the DOM has them, those of the row in brackets. */
const order = (container: Element): string => {
    const name = (el: Element) => el.tagName.toLowerCase().replace('aparte-composer-', '');
    return [...container.querySelector('.aparte-composer-shell')!.children]
        .map((el) => (el.classList.contains('aparte-composer-row') ? `[${[...el.children].map(name).join(' ')}]` : name(el))).join(' ');
};
const editor = (container: Element) => container.querySelector<HTMLElement>('.aparte-ci-editor')!;
const type = (container: Element, text: string) => { editor(container).textContent = text; editor(container).dispatchEvent(new Event('input', { bubbles: true })); };

describe('the message box', () => {
    it('is one line with no toolbar, and the text over its row with one', () => {
        expect(order(render(<AparteChat attachments />).container)).toBe('attachments [add-attachment input send]');
        cleanup();
        expect(order(render(<AparteChat attachments toolbar={<i />} />).container)).toBe('attachments input [add-attachment toolbar send]');
        cleanup();
        // `condition && <Row />` that draws nothing is no toolbar.
        expect(order(render(<AparteChat toolbar={false} />).container)).toBe('[input send]');
    });

    it('takes the layout it is given, and says it on the root', () => {
        const { container } = render(<AparteChat toolbar={<i />} composerLayout="inline" />);
        expect(order(container)).toBe('[input toolbar send]');
        expect(container.querySelector('[data-aparte-chat]')!.getAttribute('composer-layout')).toBe('inline');
        cleanup();
        expect(order(render(<AparteChat composerLayout="stacked" />).container)).toBe('input [send]');
    });

    it('keeps what is typed, and the focus, when the layout changes', () => {
        const { container, rerender } = render(<AparteChat />);
        type(container, 'Two words');
        editor(container).focus();
        rerender(<AparteChat toolbar={<i />} />);
        expect(order(container)).toBe('input [toolbar send]');
        expect(editor(container).textContent).toBe('Two words');
        expect(document.activeElement).toBe(editor(container));
        rerender(<AparteChat />);
        expect(editor(container).textContent).toBe('Two words');
        expect((container.querySelector('aparte-composer') as unknown as { value: string }).value).toBe('Two words');
    });

    it('has what is above it in a box on its edges, and no box for nothing', () => {
        expect(render(<AparteChat aboveComposer={<p>notice</p>} />).container.querySelector('.aparte-above-composer > p')?.textContent).toBe('notice');
        cleanup();
        expect(render(<AparteChat />).container.querySelector('.aparte-above-composer')).toBeNull();
    });
});
