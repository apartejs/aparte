/** A wrapper's chat in an app that keeps the open conversation in its state, on a disk of ours. */
import { vi, expect } from 'vitest';
import '../../../index.js';
import { AparteChatHost } from '../../../host/aparte-chat-host.js';
import { AparteClient } from '../../../client/aparte-client.js';
import { configFor, type Reply } from '../../../client/__tests__/chat-page.js';
import type { AparteConfig } from '../../../config/aparte-config.js';
import { AparteConversationManager } from '../../conversation-manager.js';
import { Disk, saved, settle, words } from '../saved-pages.js';
import type { AparteChatRequest } from '../../../types/chat.js';
import type { AparteMessage } from '../../../types/models.js';

const undo: (() => void)[] = [];
export const closeApps = (): void => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); };
const said = (list: readonly AparteMessage[]): string[] => list.map((m) => (m.role === 'user' ? m.content ?? '' : words(m)));

/** A store with these conversations, its manager, its config. `split`: the messages are read when one opens. */
export async function workspace(split: boolean, ...ids: string[]) {
    const disk = new Disk();
    for (const id of ids) disk.rows.set(id, saved(id, `start ${id}`));
    const requests: AparteChatRequest[] = [], replies: Reply[] = [];
    const config = configFor(requests, replies);
    const adapter = disk.adapter() as any;
    if (!split) { delete adapter.loadMeta; delete adapter.loadFull; }
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    config.setConversationManager(manager);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    /** The writes wait until the function returned is called. */
    const hold = (): (() => void) => {
        const { save, update } = adapter;
        let landed!: () => void;
        const held = new Promise<void>((r) => { landed = r; });
        adapter.save = async (c: unknown) => { await held; return save(c); };
        adapter.update = async (id: unknown, change: unknown) => { await held; return update(id, change); };
        return landed;
    };
    return { disk, config, manager, requests, replies, adapter, hold };
}
let chats = 0;
export function appOn(config: AparteConfig, first: string | null = null) {
    const el = document.createElement('div');
    el.id = `app-${++chats}`;
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as any;
    (el as any).viewport = viewport;
    const composer = document.createElement('aparte-composer') as any;
    composer.setAttribute('target', el.id);
    el.append(viewport, composer);
    document.body.append(el);
    const state = { list: [] as AparteMessage[], id: first };
    const host = new AparteChatHost({
        hostId: el.id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, resetComposer: () => composer.setValue(''),
    } as never, { config, conversationId: first, onConversationCreated: (id: string) => name(id) });
    /** The prop: handed to the host when it changes, and only then. */
    const name = (id: string | null): void => { if (id === state.id) return; state.id = id; void host.syncConversationId(id); };
    let bound: (() => void) | null = host.bind();
    undo.push(() => bound?.());
    return {
        host, state, composer, viewport, name,
        async send(replies: Reply[], text: string): Promise<Reply> {
            const n = replies.length;
            composer.setValue(text);
            composer.submit();
            await vi.waitFor(() => expect(replies).toHaveLength(n + 1));
            await settle();
            return replies.at(-1)!;
        },
        shown: () => said(host.getMessages()),
        /** React's `<Activity>`: its effects are undone, then run again on the same elements. */
        hide: () => { bound?.(); bound = null; },
        show: () => { bound = host.bind(); },
    };
}
export { settle };
