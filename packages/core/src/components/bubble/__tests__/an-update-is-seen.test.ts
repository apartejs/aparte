// @vitest-environment jsdom
/** What a person SEES after an update of a message's parts (a part under `hidden`, `display: none` or an empty turn is not seen). */
import { afterEach, describe, expect, it } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; });

const words = (id: string, content: string) => ({ id, type: 'text' as const, content });
const call = (id: string, status: string) => ({ id: `tool-${id}`, type: 'tool_call' as const, status, toolCall: { id, name: 'pay', input: { a: 1 } } });

/** What is on screen of a message: `bubble.css` hides a whole turn under `data-empty`. */
function seen(viewport: AparteChatViewport, id = 'r'): string {
    const bubble = viewport.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
    const hidden = (el: Element | null): boolean => {
        for (let at = el; at && at !== viewport; at = at.parentElement) {
            if ((at as HTMLElement).hidden || (at as HTMLElement).style.display === 'none' || at.matches('.aparte-message[data-empty]')) return true;
        }
        return false;
    };
    let out = '';
    const walk = document.createTreeWalker(bubble.querySelector('.aparte-message-content')!, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!hidden(n.parentElement)) out += n.textContent;
    return out.replace(/\s+/g, ' ').trim();
}
const dots = (viewport: AparteChatViewport): boolean => viewport.querySelector<HTMLElement>('.aparte-waiting')!.hidden === false;

function page(first: Partial<AparteMessage>): AparteChatViewport {
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(viewport);
    viewport.setMessages([{ id: 'r', role: 'assistant', timestamp: 1, status: 'completed', ...first } as AparteMessage]);
    return viewport;
}

describe('a finished message given parts in place of its text', () => {
    it('content undefined: the parts are SEEN', () => {
        const v = page({ content: 'old words' });
        v.updateMessage('r', { content: undefined, segments: [words('s', 'new words')] });
        expect(seen(v)).toBe('new words');
    });
    it('content empty: the parts are seen', () => {
        const v = page({ content: 'old words' });
        v.updateMessage('r', { content: '', segments: [words('s', 'new words')] });
        expect(seen(v)).toBe('new words');
    });
    it('a message kept with nothing in it, then given parts', () => {
        const v = page({ content: '' });
        v.updateMessage('r', { segments: [words('s', 'new words')] });
        expect(seen(v)).toBe('new words');
    });
});

describe('a reply on its way, given its parts whole', () => {
    it('the waiting dots go when its words are there', () => {
        const v = page({ content: '' });
        v.appendMessage({ id: 'r2', role: 'assistant', content: '', status: 'streaming', timestamp: 2 });
        const second = v.querySelector('aparte-chat-bubble[message-id="r2"]')!;
        expect(second.querySelector<HTMLElement>('.aparte-waiting')!.hidden).toBe(false);
        v.updateMessage('r2', { segments: [words('s', 'new words')] });
        expect(seen(v, 'r2')).toBe('new words');
        expect(second.querySelector<HTMLElement>('.aparte-waiting')!.hidden).toBe(true);
    });
});

describe('segments taken back', () => {
    it('undefined, on a message drawn by its path (a conversation kept with its versions): its content shows', () => {
        const v = page({ content: 'x' });
        v.importTree({ headId: 'r', messages: [{ parentId: null, message: { id: 'r', role: 'assistant', timestamp: 1, status: 'completed', content: 'the content', segments: [words('s', 'old words')] } as AparteMessage }] });
        v.updateMessage('r', { segments: undefined });
        expect(seen(v)).toBe('the content');
    });
    it('the last one removed: the content the message holds shows', () => {
        const v = page({ content: 'the content', segments: [words('s', 'old words')] });
        v.removeSegment('r', 's');
        expect(seen(v)).toBe('the content');
    });
    it('one of a type nothing draws, removed: it leaves the screen', () => {
        const v = page({ content: '', segments: [words('s', 'words'), { id: 'x', type: 'progress', fallback: 'Uploading…' } as never] });
        expect(seen(v)).toBe('words Uploading…'.replace(' ', ''));
        v.removeSegment('r', 'x');
        expect(seen(v)).toBe('words');
    });
    it('an error card removed: the message is no longer marked as failed', () => {
        const v = page({ content: '', segments: [words('s', 'words'), { id: 'e', type: 'error', content: 'boom' } as never] });
        expect(v.querySelector('.aparte-message')!.hasAttribute('data-error')).toBe(true);
        v.removeSegment('r', 'e');
        expect(v.querySelector('.aparte-message')!.hasAttribute('data-error')).toBe(false);
    });
});

describe('a call waiting for the person', () => {
    const asks = (): AparteChatViewport => {
        const v = page({ content: 'first' });
        v.appendMessage({ id: 'a', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [call('c', 'awaiting-approval') as never] } as AparteMessage);
        expect(v.hasAttribute('data-busy')).toBe(true);
        return v;
    };
    it('replaced by words, segments undefined: the thread is free again', () => {
        const v = asks();
        v.updateMessage('a', { content: 'Cancelled.', segments: undefined });
        expect(v.hasAttribute('data-busy')).toBe(false);
    });
    it('replaced by words, segments empty: the thread is free again', () => {
        const v = asks();
        v.updateMessage('a', { content: 'Cancelled.', segments: [] });
        expect(v.hasAttribute('data-busy')).toBe(false);
    });
    it('its row removed: the thread is free again', () => {
        const v = asks();
        v.removeSegment('a', 'tool-c');
        expect(v.hasAttribute('data-busy')).toBe(false);
    });
});

describe('an unknown part, updated', () => {
    it('does not close what the reader opened beside it', () => {
        const v = page({ content: '', segments: [{ id: 'k', type: 'thinking', content: 'hm' } as never, { id: 'x', type: 'progress', fallback: '10 %' } as never] });
        const fold = v.querySelector<HTMLDetailsElement>('[data-segment-id="k"]')!;
        fold.querySelector('summary')!.click();
        fold.open = true;
        v.updateSegment('r', 'x', { fallback: '20 %' } as never);
        const now = v.querySelector<HTMLDetailsElement>('[data-segment-id="k"]')!;
        expect(now.open).toBe(true);
    });
});
void dots;
