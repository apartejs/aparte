// @vitest-environment jsdom
/**
 * A part of a type nothing draws shows its `fallback`, and follows it when the app updates it. And a conversation kept with its
 * versions reads the Markdown of each reply once as it opens.
 */
import { afterEach, describe, expect, it } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; });
const words = (id: string, content: string) => ({ id, type: 'text' as const, content });

describe('a part of a type nothing draws', () => {
    it('updated by the app: its new words are on the screen', () => {
        const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        document.body.append(v);
        v.setMessages([{ id: 'r', role: 'assistant', timestamp: 1, status: 'completed', content: '', segments: [words('s', 'words'), { id: 'x', type: 'progress', fallback: '10 %' }] } as unknown as AparteMessage]);
        expect(v.querySelector('.aparte-segments')!.textContent).toContain('10 %');
        v.updateSegment('r', 'x', { fallback: '20 %' } as never);
        expect(v.querySelector('.aparte-segments')!.textContent).toContain('20 %');
        expect(v.querySelector('.aparte-segments')!.textContent).not.toContain('10 %');
    });
});

describe('a conversation kept with its versions, opened', () => {
    it('reads the Markdown of a reply once', () => {
        const read: string[] = [];
        const host = document.createElement('div');
        host.setAttribute('data-aparte-chat', '');
        document.body.append(host);
        const config = new AparteConfig();
        config.setMarkdownProvider((text: string) => { read.push(text); return `<p>${text}</p>`; });
        attachConfig(host, config);
        const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        host.append(v);
        read.length = 0;
        const reply = 'before\n\n```js\n1\n```\n\nafter';
        // As 1.x keeps it: the text, and the parts core derived from it.
        v.importTree({ headId: 'r', messages: [{ parentId: null, message: { id: 'r', role: 'assistant', timestamp: 1, status: 'completed', content: reply } as AparteMessage }] });
        expect(read.filter((t) => t.includes('```'))).toEqual([]);
    });
});
