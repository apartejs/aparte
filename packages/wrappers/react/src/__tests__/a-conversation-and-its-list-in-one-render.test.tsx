/** A parent that changes `conversationId` and `messages` in one render: see the story it plays. */
import { afterEach, it, vi } from 'vitest';
import { createRef, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import type { AparteChatImperativeApi, AparteConfig, AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { aListPerConversation } from './a-list-per-conversation';

afterEach(cleanup);

it('each conversation keeps its own messages', async () => {
    await aListPerConversation(async (config) => {
        const chat = createRef<AparteChatImperativeApi>();
        let open!: (id: string | null) => void;
        function Page({ config }: { config: AparteConfig }) {
            const [id, setId] = useState<string | null>(null);
            const [lists, setLists] = useState<Record<string, AparteMessage[]>>({});
            open = setId;
            return (
                <AparteChat
                    ref={chat} config={config} conversationId={id} messages={lists[id ?? ''] ?? []}
                    onMessagesChange={(m) => setLists((l) => ({ ...l, [chat.current!.getConversationId() ?? '']: m }))}
                    onConversationCreated={(created) => {
                        setLists((l) => ({ ...l, [created]: l[created] ?? l[''] ?? [], '': [] }));
                        setId(created);
                    }}
                />
            );
        }
        const { container } = render(<Page config={config} />);
        await vi.waitFor(() => { if (!chat.current) throw new Error('not mounted'); });
        return { root: container, chat: () => chat.current!, open: async (id) => { act(() => open(id)); } };
    });
});
