// @vitest-environment jsdom
/**
 * A conversation opened again keeps the room under its last reply.
 *
 * The transcript keeps an empty block after its last message, sized so a question can sit at the top
 * with a short reply under it. Drawing a saved tree emptied the list whole, that block with it.
 */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../aparte-chat-viewport.js';

afterEach(() => { document.body.innerHTML = ''; });

it('a saved tree is drawn above the block that holds that room', () => {
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(viewport);
    viewport.setMessages([{ id: 'u', role: 'user', content: 'a', timestamp: 1 }, { id: 'a', role: 'assistant', content: 'b', timestamp: 2 }]);
    const room = viewport.querySelector('.aparte-bottom-spacer');
    expect(room).not.toBeNull();
    viewport.importTree(viewport.exportTree());
    expect(viewport.querySelector('.aparte-bottom-spacer')).toBe(room);
    expect(room!.previousElementSibling?.getAttribute('message-id')).toBe('a');
});
