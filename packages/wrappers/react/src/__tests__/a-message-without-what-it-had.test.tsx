// @vitest-environment jsdom
/**
 * The parent hands its list, where a message no longer has its parts (or its content, its files, its usage): it is drawn without
 * them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(() => { cleanup(); });
const wait = (ms = 30): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
const hidden = (el: Element | null): boolean => { for (let at = el; at; at = at.parentElement) if ((at as HTMLElement).hidden || (at as HTMLElement).style.display === 'none' || at.matches('.aparte-message[data-empty]')) return true; return false; };
function seen(root: ParentNode, id: string): string {
    const box = root.querySelector(`aparte-chat-bubble[message-id="${id}"] .aparte-body`)!;
    let out = '';
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!hidden(n.parentElement) && !n.parentElement!.closest('.aparte-header, .aparte-footer')) out += n.textContent;
    return out.replace(/\s+/g, ' ').trim();
}
const words = (id: string, content: string) => ({ id, type: 'text' as const, content });

describe.each([['the last message', false], ['a message that is not the last', true]])('%s, handed again by the parent', (_what, more) => {
    const list = (m: Partial<AparteMessage>): AparteMessage[] => [
        { id: 'u', role: 'user', content: 'q', timestamp: 1 },
        { id: 'a', role: 'assistant', timestamp: 2, status: 'completed', ...m } as AparteMessage,
        ...(more ? [{ id: 'z', role: 'user' as const, content: 'later', timestamp: 3 }] : []),
    ];
    const swap = async (before: Partial<AparteMessage>, after: Partial<AparteMessage>): Promise<string> => {
        const first = list(before), second = list(after);
        const { container, rerender } = render(<AparteChat messages={first} />);
        await wait();
        rerender(<AparteChat messages={second} />);
        await wait();
        return seen(container, 'a');
    };
    it('without its parts, with new words: the new words', async () => {
        expect(await swap({ segments: [words('s', 'old words')] }, { content: 'new words' })).toBe('new words');
    });
    it('without its parts, its content as it was: the content', async () => {
        expect(await swap({ content: 'the content', segments: [words('s', 'old words')] }, { content: 'the content' })).toBe('the content');
    });
    it('with parts in place of its words: the parts', async () => {
        expect(await swap({ content: 'old words' }, { segments: [words('s', 'new words')] })).toBe('new words');
    });
    it('with a call in place of its words: the call', async () => {
        expect(await swap({ content: 'old words' }, { segments: [{ id: 'tool-c', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'search', input: {} }, result: 'ok' } as never] })).toContain('search');
    });
});
describe('a person’s message', () => {
    it('without its file any more', async () => {
        const list = (m: Partial<AparteMessage>): AparteMessage[] => [{ id: 'a', role: 'user', content: 'look', timestamp: 1, ...m } as AparteMessage];
        const { container, rerender } = render(<AparteChat messages={list({ attachments: [{ id: 'f', name: 'notes.pdf', type: 'application/pdf', url: 'https://a.example/n.pdf' }] as never })} />);
        await wait();
        expect(seen(container, 'a')).toContain('notes.pdf');
        rerender(<AparteChat messages={list({})} />);
        await wait();
        expect(seen(container, 'a')).toBe('look');
    });
});
