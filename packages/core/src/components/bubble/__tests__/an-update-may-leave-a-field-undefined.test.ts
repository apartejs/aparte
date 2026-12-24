// @vitest-environment jsdom
/**
 * `updateMessage(id, { content: m.content, segments: m.segments })` hands over a field that is not there:
 * both are optional. The message is drawn without it, as a list handed whole is. It used to throw, after the
 * conversation had taken the change and before the screen had.
 */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; });
const words = (text: string) => [{ id: 's', type: 'text' as const, content: text }];

function page(first: Partial<AparteMessage>) {
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(viewport);
    viewport.setMessages([{ id: 'r', role: 'assistant', timestamp: 1, status: 'completed', ...first } as AparteMessage]);
    return { viewport, seen: () => viewport.querySelector('aparte-chat-bubble')!.textContent!.trim() };
}

it('content undefined beside new segments: the new words are drawn, and held', () => {
    const { viewport, seen } = page({ content: 'old words' });
    viewport.updateMessage('r', { content: undefined, segments: words('new words') });
    expect(seen()).toContain('new words');
    expect(seen()).not.toContain('old words');
    expect(viewport.getMessage('r')!.segments).toHaveLength(1);
});

it('segments undefined beside new content: the new words are drawn, and held', () => {
    const { viewport, seen } = page({ segments: words('old words') });
    viewport.updateMessage('r', { content: 'new words', segments: undefined });
    expect(seen()).toContain('new words');
    expect(seen()).not.toContain('old words');
    expect(viewport.getMessage('r')!.content).toBe('new words');
});

it('segments undefined alone: the content the message holds is what shows', () => {
    const { viewport, seen } = page({ content: 'the content', segments: words('old words') });
    viewport.updateMessage('r', { segments: undefined });
    expect(seen()).toContain('the content');
    expect(seen()).not.toContain('old words');
});
