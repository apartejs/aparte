/**
 * A disk that outlives a page, and the ordinary pages that open on it: `<aparte-chat>`,
 * `AparteClient`, the manager and the controller of the persistence guide. Two pages are two tabs;
 * two chats of one page share its manager.
 */
import '../../index.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { attachConfig, detachConfig } from '../../config/config-context.js';
import { AparteClient } from '../../client/aparte-client.js';
import type { AparteClientOptions } from '../../client/aparte-client.js';
import { AparteConversationManager, type ConversationManagerOptions } from '../conversation-manager.js';
import { AparteConversationController } from '../conversation-controller.js';
import type { AparteConversation, AparteStorageAdapter } from '../types.js';
import type { AparteMessage } from '../../types/index.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';

const later = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class Disk {
    readonly rows = new Map<string, string>();
    reads = 0;
    writes = 0;
    /** How long an answer takes. */
    slow = 0;
    /** Refuse the writes: a full disk. */
    full = false;

    constructor(...seed: AparteConversation[]) {
        for (const c of seed) this.rows.set(c.id, JSON.stringify(c));
    }

    /**
     * `update`: this store reads, changes and writes in one step, as an IndexedDB transaction does.
     * `hooks`: it renames, pins and archives on its own row.
     */
    adapter({ update = true, hooks = false, alive = () => true }: { update?: boolean; hooks?: boolean; alive?: () => boolean } = {}): AparteStorageAdapter {
        const answer = (): Promise<void> | void => (this.slow ? later(this.slow) : undefined);
        const put = (c: AparteConversation, text = JSON.stringify(c)): void => {
            if (!alive()) return;
            if (this.full) throw new Error('disk full');
            this.writes++;
            this.rows.set(c.id, text);
        };
        const row = (id: string, change: (c: AparteConversation) => void): void => { const c = this.read(id); change(c); put(c); };
        return {
            loadAll: async () => { this.reads++; await answer(); return [...this.rows.keys()].map((id) => this.read(id)); },
            loadMeta: async () => [...this.rows.keys()].map((id) => { const { messages: _m, tree: _t, ...meta } = this.read(id); return meta; }),
            loadFull: async (id) => { this.reads++; await answer(); return this.rows.has(id) ? this.read(id) : null; },
            save: async (c) => { const text = JSON.stringify(c); await answer(); put(c, text); },
            delete: async (id) => { this.rows.delete(id); },
            ...(update ? {
                update: async (id: string, change: (stored: AparteConversation | null) => AparteConversation | null) => {
                    await answer();
                    const next = change(this.rows.has(id) ? this.read(id) : null);
                    if (next) put(next);
                },
            } : {}),
            ...(hooks ? {
                rename: async (id: string, title: string) => row(id, (c) => { c.title = title; c.autoTitle = false; }),
                archive: async (id: string) => row(id, (c) => { c.archivedAt = 5; }),
            } : {}),
        };
    }

    read(id: string): AparteConversation { return JSON.parse(this.rows.get(id)!) as AparteConversation; }
    /** Every message kept, every version included. */
    kept(id: string): string[] { return (this.read(id).tree?.messages.map((n) => n.message) ?? this.read(id).messages).map(words); }
}

/** What a message says, whoever wrote it. */
export const words = (m: AparteMessage): string =>
    (m.segments ?? []).filter((s) => s.type === 'text').map((s) => (s as { content: string }).content).join('') || (m.content ?? '');

export const conversation = (id: string, ...messages: AparteMessage[]): AparteConversation =>
    ({ id, title: id, createdAt: 1, updatedAt: 1, messages, schemaVersion: 2 });
export const asked = (id: string, content = id): AparteMessage => ({ id, role: 'user', content, timestamp: 1 });
export const answered = (id: string, content = id): AparteMessage => ({ id, role: 'assistant', content, timestamp: 1, status: 'completed' });

/** A reply being written by the model: the test says it and ends it. */
export interface Reply { say(text: string): void; end(): void; }

export interface PageOptions {
    chats?: string[];
    update?: boolean;
    hooks?: boolean;
    adapter?: AparteStorageAdapter;
    manager?: ConversationManagerOptions;
    /** A manager of the test's own, whose list it reads itself. */
    using?: AparteConversationManager;
    client?: Omit<AparteClientOptions, 'config'>;
    keepDrafts?: boolean;
    configure?: (config: AparteConfig) => void;
}

let pages = 0;

export async function openPage(disk: Disk, options: PageOptions = {}) {
    const tab = ++pages;
    let alive = true;
    const manager = options.using ?? new AparteConversationManager(
        options.adapter ?? disk.adapter({ update: options.update ?? true, hooks: options.hooks ?? false, alive: () => alive }),
        { saveWhileStreaming: false, ...options.manager },
    );
    if (!options.using) await manager.init();
    const chats: Record<string, Awaited<ReturnType<typeof openChat>>> = {};
    const undo: (() => void)[] = [];

    async function openChat(name: string) {
        // A config of its own, so a page's client answers its own chats only.
        const config = new AparteConfig();
        const replies: Reply[] = [];
        const requests: { messages: { role: string; content: unknown }[] }[] = [];
        config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        config.setKeyProvider(() => 'k');
        config.setTransport({
            chat: async (_provider: unknown, request: never) => {
                requests.push(structuredClone(request));
                return new ReadableStream({
                    start(c) {
                        replies.push({
                            say: (delta) => { try { c.enqueue({ type: 'text', delta }); } catch { /* cut */ } },
                            end: () => { try { c.enqueue({ type: 'done' }); c.close(); } catch { /* cut */ } },
                        });
                    },
                });
            },
        } as never);
        config.setConversationManager(manager);
        options.configure?.(config);
        const el = document.createElement('aparte-chat');
        el.id = `${name}-${tab}`;
        attachConfig(el, config);
        document.body.append(el);
        const viewport = (el as unknown as { viewport: AparteChatViewport }).viewport;
        const client = new AparteClient({ ...options.client, config });
        client.start();
        const controller = new AparteConversationController({
            hostId: el.id, host: el,
            getMessages: () => viewport.getMessages(),
            setMessages: (m) => viewport.setMessages(m),
            appendMessage: (m) => viewport.appendMessage(m),
            clearMessages: (o) => viewport.clearAll(o),
            exportTree: () => viewport.exportTree(),
            importTree: (t) => viewport.importTree(t),
        }, { manager, keepDrafts: options.keepDrafts ?? false });
        const unbind = controller.bind();
        undo.push(() => { client.stop(); unbind(); detachConfig(el); el.remove(); });
        const composer = el.querySelector('aparte-composer')!;
        return {
            el, viewport, controller, config, client, composer, replies, requests,
            open: (id: string | null) => controller.setConversationId(id),
            type: (text: string) => { composer.setValue(text); composer.submit(); },
            /** The transcript, as the bubbles draw it. */
            shown: () => viewport.getMessages().map(words),
            fire: (type: string, detail: Record<string, unknown> = {}) =>
                viewport.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: el.id, ...detail } })),
        };
    }
    for (const name of options.chats ?? ['chat']) chats[name] = await openChat(name);
    return {
        manager, chats, chat: chats[(options.chats ?? ['chat'])[0]!]!,
        /** The page dies: nothing it still does reaches the disk. */
        close: () => { alive = false; for (const u of undo.splice(0)) u(); },
    };
}

/** A turn, end to end: the question sent, the reply written in full. */
export async function exchange(chat: { type(text: string): void; replies: Reply[] }, question: string, reply: string, until: (test: () => void) => Promise<unknown>): Promise<void> {
    const at = chat.replies.length;
    chat.type(question);
    await until(() => { if (chat.replies.length <= at) throw new Error('no reply asked yet'); });
    chat.replies[at]!.say(reply);
    chat.replies[at]!.end();
}

/** What a person reads once every tab is closed and the conversation opened again. */
export async function reopened(disk: Disk, id: string): Promise<string[]> {
    const page = await openPage(disk);
    await page.chat.open(id);
    const shown = page.chat.shown();
    page.close();
    return shown;
}
export const settle = later;
