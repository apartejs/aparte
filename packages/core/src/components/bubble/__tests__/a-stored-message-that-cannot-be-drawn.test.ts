// @vitest-environment jsdom
/**
 * A stored message core cannot draw (a tool's renderer that no longer reads an old result, a text that
 * came back null) costs that part alone. The conversation stopped loading there, and the next save
 * wrote it without everything after it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import { aparteGlobalConfig } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';

afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.unregisterToolRenderer('old'); vi.restoreAllMocks(); });

const call = { id: 's', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'old', input: {} }, result: 'x' };
const damages: [string, object[], () => void][] = [
    ['its tool is drawn by a renderer that throws', [call], () => aparteGlobalConfig.registerToolRenderer('old', { render: () => { throw new Error('a shape it no longer reads'); } })],
    ['its tool is mounted by a card that throws', [call], () => aparteGlobalConfig.registerToolRenderer('old', { render: () => '<div></div>', setup: () => { throw new Error('a shape it no longer reads'); } })],
    ['its text is null', [{ id: 's', type: 'text', content: null }], () => {}],
];

describe.each(damages)('%s', (_what, segments, declare) => {
    it.each(['setMessages', 'importTree'] as const)('those after it stay, given by %s', (how) => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => {});
        declare();
        const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        document.body.append(v);
        const messages = [
            { id: 'u1', role: 'user', content: 'one', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [...segments, { id: 't', type: 'text', content: 'after the call' }] },
            { id: 'u2', role: 'user', content: 'two', timestamp: 3 },
            { id: 'a2', role: 'assistant', content: 'the last', timestamp: 4, status: 'completed' },
        ] as never[];
        if (how === 'setMessages') v.setMessages(messages);
        else v.importTree({ headId: 'a2', messages: messages.map((message, i) => ({ message, parentId: i ? (messages[i - 1] as { id: string }).id : null })) } as never);
        expect(v.getMessages().map((m) => m.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
        expect(v.textContent).toContain('the last');
        // Not without a word: a developer is told which drawing failed. And only that part is missing.
        if (segments[0] === call) {
            expect(said).toHaveBeenCalled();
            expect(v.textContent).toContain('after the call');
            expect(v.textContent).toContain('old');
        }
    });
});
