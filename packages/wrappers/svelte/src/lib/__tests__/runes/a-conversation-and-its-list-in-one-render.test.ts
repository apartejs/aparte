/** A parent that changes `conversationId` and `messages` in one render: see the story it plays. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick, type ComponentType } from 'svelte';
import { registerAllComponents } from '@aparte/core';
import type { AparteChatImperativeApi } from '@aparte/core';
import Host from './ListPerConversationHost.svelte';
import { aListPerConversation } from '../a-list-per-conversation';

registerAllComponents();
afterEach(cleanup);

it.each([
    ['the list handed back in a callback', {}],
    ['bind:messages', { bound: true }],
])('each conversation keeps its own messages (%s)', async (_name, props) => {
    await aListPerConversation(async (config) => {
        const { component, container } = render(Host as unknown as ComponentType, { props: { config, ...props } });
        const page = component as unknown as { getChat(): AparteChatImperativeApi; open(id: string | null): void };
        await tick();
        return { root: container, chat: () => page.getChat(), open: (id) => { page.open(id); return tick(); } };
    });
});
