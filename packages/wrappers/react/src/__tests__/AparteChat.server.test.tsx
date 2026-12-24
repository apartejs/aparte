import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AparteLogicConfig, createChatSession } from '@aparte/core/logic';
import { AparteChat } from '../components/AparteChat';

describe('<AparteChat> on the server', () => {
    it('renders AparteChat to a string, with no browser API at hand', () => {
        const html = renderToString(<AparteChat centerWhenEmpty emptyState={<p>Ask me anything…</p>} />);
        expect(html).toContain('data-aparte-chat');
        // The elements wait for hydration: the browser upgrades them only once React has the page.
        expect(html).toMatch(/data-aparte-chat=""[^>]*defer-hydration|defer-hydration[^>]*data-aparte-chat/);
        expect(html).toContain('<aparte-composer');
        expect(html).toContain('Ask me anything…');
    });

    it('renders the messages it is given', () => {
        const html = renderToString(
            <AparteChat messages={[{ id: 'm1', role: 'assistant', content: 'Rendered on the server', timestamp: 0 }]} />,
        );
        expect(html).toContain('<aparte-chat-bubble');
    });

    it('renders the messages of the session it is given, and not the empty state', () => {
        const session = createChatSession({ config: new AparteLogicConfig(), initial: [{ id: 's1', role: 'user', content: 'Said before', timestamp: 0 }] });
        const html = renderToString(<AparteChat session={session} centerWhenEmpty emptyState={<p>Ask me anything…</p>} />);
        expect(html).toContain('<aparte-chat-bubble');
        expect(html).not.toContain('Ask me anything…');
    });

    it('draws who wrote a message, and a notice, in the HTML it sends', () => {
        const html = renderToString(<AparteChat messages={[{ id: 'h1', role: 'assistant' as const, author: { name: 'Marie', type: 'human' as const }, content: 'Marie here.', timestamp: 0 }, { id: 'n1', role: 'assistant' as const, kind: 'notice' as const, content: 'Marie joined the conversation', timestamp: 0 }]} />);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*name="Marie"/);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*data-author-type="human"/);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*data-kind="notice"/);
    });

    it('says that a message is the summary of what came before it', () => {
        const html = renderToString(<AparteChat messages={[{ id: 'k1', role: 'user' as const, compaction: true as const, content: 'They chose Lille.', timestamp: 0 }]} />);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*data-kind="compaction"/);
    });
});
