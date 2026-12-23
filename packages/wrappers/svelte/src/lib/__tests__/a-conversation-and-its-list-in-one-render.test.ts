/** A parent that changes `conversationId` and `messages` in one render: see the story it plays. */
import { afterEach, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick, type ComponentType } from 'svelte';
import { registerAllComponents } from '@aparte/core';
import type { AparteChatImperativeApi } from '@aparte/core';
import Host from './ListPerConversationHost.svelte';
import RunesHost from './runes/ListPerConversationHost.svelte';
import { aListPerConversation } from './a-list-per-conversation';

registerAllComponents();
afterEach(cleanup);

it.each([
    ['Svelte 4', Host, {}],
    ['Svelte 5', RunesHost, {}],
    ['Svelte 5, bind:messages', RunesHost, { bound: true }],
])('%s: each conversation keeps its own messages', async (_name, Page, props) => {
    await aListPerConversation(async (config) => {
        const { component, container } = render(Page as unknown as ComponentType, { props: { config, ...props } });
        const page = component as unknown as { getChat(): AparteChatImperativeApi; open(id: string | null): void };
        await tick();
        return { root: container, chat: () => page.getChat(), open: (id) => { page.open(id); return tick(); } };
    });
});
