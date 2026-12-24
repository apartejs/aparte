import { describe, it, expect, vi } from 'vitest';
import { AparteLogicConfig, createChatSession } from '@aparte/core/logic';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import AparteChat from '../AparteChat.vue';
import { useChatMessage, useSessionSnapshot } from '../../composables/useChatSession';

describe('<AparteChat> (Vue) on the server', () => {
    it('renders AparteChat to a string, with no browser API at hand', async () => {
        const app = createSSRApp({
            render: () => h(AparteChat, { centerWhenEmpty: true }, { 'empty-state': () => h('p', 'Ask me anything…') }),
        });
        const html = await renderToString(app);
        expect(html).toContain('data-aparte-chat');
        // The elements wait for hydration: the browser upgrades them only once Vue has the page.
        expect(html).toContain('defer-hydration');
        expect(html).toContain('<aparte-composer');
        expect(html).toContain('Ask me anything…');
    });

    it('renders the messages it is given', async () => {
        const app = createSSRApp({
            render: () => h(AparteChat, { messages: [{ id: 'm1', role: 'assistant', content: 'Rendered on the server', timestamp: 0 }] }),
        });
        const html = await renderToString(app);
        expect(html).toContain('<aparte-chat-bubble');
    });

    it('renders the messages of the session it is given, and not the empty state', async () => {
        const session = createChatSession({ config: new AparteLogicConfig(), initial: [{ id: 's1', role: 'user', content: 'Said before', timestamp: 0 }] });
        const html = await renderToString(createSSRApp({ render: () => h(AparteChat, { session, centerWhenEmpty: true }, { 'empty-state': () => h('p', 'Ask me anything…') }) }));
        expect(html).toContain('<aparte-chat-bubble');
        expect(html).not.toContain('Ask me anything…');
    });

    it('draws who wrote a message, and a notice, in the HTML it sends', async () => {
        const app = createSSRApp({ render: () => h(AparteChat, { messages: [{ id: 'h1', role: 'assistant' as const, author: { name: 'Marie', type: 'human' as const }, content: 'Marie here.', timestamp: 0 }, { id: 'n1', role: 'assistant' as const, kind: 'notice' as const, content: 'Marie joined the conversation', timestamp: 0 }] }) });
        const html = await renderToString(app);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*name="Marie"/);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*data-author-type="human"/);
        expect(html).toMatch(/<aparte-chat-bubble[^>]*data-kind="notice"/);
    });

    it('reads a session it is given, and listens to nothing: it outlives the request', async () => {
        const session = createChatSession({ config: new AparteLogicConfig(), initial: [{ id: 'm1', role: 'user', content: 'from the session', timestamp: 0 }] });
        const [snapshot, message] = [vi.spyOn(session, 'subscribe'), vi.spyOn(session, 'subscribeMessage')];
        const app = createSSRApp({
            setup() {
                const read = useSessionSnapshot(session), one = useChatMessage(session, 'm1');
                return () => h('p', `${read.value.messageIds.length} ${one.value?.content}`);
            },
        });
        expect(await renderToString(app)).toContain('1 from the session');
        expect(snapshot).not.toHaveBeenCalled();
        expect(message).not.toHaveBeenCalled();
    });
});
