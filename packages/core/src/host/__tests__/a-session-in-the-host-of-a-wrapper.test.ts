/** @vitest-environment jsdom */
/**
 * What a wrapper hands its host beside a session: a list, a config, a conversation. The session holds the
 * messages; nothing given beside it is written in it, and what it held is not told as emptied.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { resolveConfig } from '../../config/config-context.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteChatSession } from '../../types/session.js';
import type { AparteMessage } from '../../types/models.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
const says = (id: string): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1 });
const session = (config = new AparteLogicConfig(), ...ids: string[]): AparteChatSession => createChatSession({ config, initial: ids.map(says) });
const ids = (list: readonly AparteMessage[]): string[] => list.map((m) => m.id);

function wrapper(options: ConstructorParameters<typeof AparteChatHost>[1] = {}, given: AparteMessage[] = []) {
    const el = document.createElement('div');
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    el.append(viewport);
    document.body.append(el);
    const state = { list: given, told: [] as string[][] };
    const host = new AparteChatHost({
        hostId: 'w', host: el, viewport, setMessages: (list: AparteMessage[]) => { state.list = list; }, getMessages: () => state.list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: (list: AparteMessage[]) => { state.told.push(ids(list)); },
    } as never, options);
    const unbind = host.bind();
    undo.push(unbind);
    return { el, host, state, unbind };
}

describe('a list changed in the same render as the session', () => {
    it.each([['the other session’s', ['b1']], ['empty', []]] as const)('%s: it is never written in the one that is left', async (_what, next) => {
        const [a, b] = [session(undefined, 'a1', 'a2'), session(undefined, 'b1')];
        const w = wrapper({ session: a });
        await settle();
        // The framework renders: its list first, then the session.
        w.state.list = next.map(says);
        w.host.setSession(b);
        await settle();
        w.host.syncBubbles();
        expect(ids(a.getMessages())).toEqual(['a1', 'a2']);
        expect(ids(b.getMessages())).toEqual(['b1']);
        expect(ids(w.state.list)).toEqual(['b1']);
        w.state.list = [says('a1'), says('a2')];
        w.host.setSession(a);
        await settle();
        expect([ids(a.getMessages()), ids(b.getMessages())]).toEqual([['a1', 'a2'], ['b1']]);
    });
});

it('unmounted, the parent is not told that its list is empty', async () => {
    const w = wrapper({ session: session(undefined, 'a1') });
    await settle();
    w.unbind();
    expect(w.state.told.at(-1)).toEqual(['a1']);
    expect(ids(w.state.list)).toEqual(['a1']);
});

describe('what the developer is told', () => {
    it('of messages of their own given beside a session, and of a conversation', async () => {
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        wrapper({ session: session(), conversationId: 'c1' }, [says('mine')]);
        await settle();
        expect(warned.mock.calls.flat().join(' ')).toContain('does not read what is given beside it: conversationId, messages');
    });

    it('nothing, of messages this chat drew before it was given a session, or drew of it in a mount before', async () => {
        const warned = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
        const w = wrapper();
        w.host.appendMessage(says('before'));
        w.host.setSession(session());
        await settle();
        const s = session(undefined, 'a1');
        wrapper({ session: s }, [says('a1')]);
        await settle();
        expect(warned).not.toHaveBeenCalled();
    });
});

it('a config given while a session shows its own is for the chat it leaves behind', async () => {
    const [first, second, its] = [new AparteConfig(), new AparteConfig(), new AparteConfig()];
    const w = wrapper({ config: first, session: createChatSession({ config: its }) });
    await settle();
    expect(resolveConfig(w.el)).toBe(its);
    w.host.setConfig(second);
    expect(resolveConfig(w.el)).toBe(its);
    w.host.setSession(undefined);
    expect(resolveConfig(w.el)).toBe(second);
});
