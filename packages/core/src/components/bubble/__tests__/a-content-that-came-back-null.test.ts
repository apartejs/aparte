// @vitest-environment jsdom
/**
 * A message a store gives back with `content: null` (a file sent alone, a reply made of its parts, on a server that turns '' into
 * NULL): nothing is written in its place.
 */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';

afterEach(() => { document.body.innerHTML = ''; });
const body = (v: Element, id: string): string => v.querySelector(`aparte-chat-bubble[message-id="${id}"] .aparte-message-content`)!.textContent!.replace(/Typing/, '').trim();

for (const how of ['setMessages', 'importTree'] as const) it(`content null, given by ${how}: nothing is written in its place`, () => {
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(v);
    const list = [
        { id: 'u', role: 'user', content: null, timestamp: 1, attachments: [{ id: 'f', name: 'notes.pdf', type: 'application/pdf', url: 'https://a.example/n.pdf' }] },
        { id: 'a', role: 'assistant', content: null, timestamp: 2, status: 'completed' },
    ] as never[];
    if (how === 'setMessages') v.setMessages(list);
    else v.importTree({ headId: 'a', messages: list.map((message: { id: string }, i: number) => ({ message, parentId: i ? 'u' : null })) } as never);
    expect([body(v, 'u'), body(v, 'a')]).toEqual(['', '']);
});
