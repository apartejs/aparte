/** Two `<AparteChat>` on one conversation: neither writes over the other. */
import { StrictMode, useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import type { AparteConfig, AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { chatIn, setup } from './chats-on-one-manager';

afterEach(cleanup);

it.each([['its own list', false], ['the parent’s list', true]])('two chats on one conversation, %s: the two exchanges are saved, one after the other', async (_label, controlled) => {
    const { page, disk } = await setup();
    const a = page(), b = page();
    function Chat({ config }: { config: AparteConfig }) {
        const [messages, setMessages] = useState<AparteMessage[]>([]);
        return controlled
            ? <AparteChat config={config} conversationId="X" messages={messages} onMessagesChange={setMessages} />
            : <AparteChat config={config} conversationId="X" />;
    }
    const ui = render(<StrictMode><Chat config={a.config} /><Chat config={b.config} /></StrictMode>);
    const [rootA, rootB] = [...ui.container.querySelectorAll('[data-aparte-chat]')];
    const chatA = chatIn(rootA!), chatB = chatIn(rootB!);
    await vi.waitFor(() => { expect(chatA.shown()).toEqual(['X0']); expect(chatB.shown()).toEqual(['X0']); });
    chatA.send('question A');
    await vi.waitFor(() => expect(a.replies).toHaveLength(1));
    a.replies[0]!.say('reply');
    chatB.send('question B');
    await vi.waitFor(() => expect(b.replies).toHaveLength(1));
    b.replies[0]!.say('reply B'); b.replies[0]!.end();
    await vi.waitFor(() => expect(disk('X')).toContain('reply B'));
    a.replies[0]!.say(' A'); a.replies[0]!.end();
    await vi.waitFor(() => expect(disk('X')).toEqual(['start X', 'question A', 'reply A', 'question B', 'reply B']));
    a.client.stop(); b.client.stop();
});
