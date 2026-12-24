/** A disk that outlives a page, a page that can be closed at any moment, and a scripted model. Node. */
import { AparteLogicConfig } from '../../config/logic-config.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { linkConversation, type AparteConversationLinkOptions } from '../link-conversation.js';
import type { AparteConversation } from '../types.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import type { AparteSessionOptions, AparteSessionSnapshot } from '../../types/session.js';
import type { TakeLock } from '../../utils/page-lock.js';

export const settle = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
export const says = (delta: string): AparteStreamEvent => ({ type: 'text', delta }) as AparteStreamEvent;
export const tool = (id: string, input: Record<string, unknown> = { euros: 3 }): AparteStreamEvent => ({ type: 'tool_use', id, name: 'pay', input }) as AparteStreamEvent;
export const words = (m: AparteMessage | undefined): string => (m?.segments ?? []).filter((s) => s.type === 'text').map((s) => (s as { content: string }).content).join('');

/** The locks of one browser: a page that closes gives back its own. */
export class Locks {
    private readonly _held = new Map<string, { page: object; wake: (() => void)[] }>();
    for(page: object): TakeLock {
        return async (name, wait) => {
            for (let at = this._held.get(name); at; at = this._held.get(name)) {
                if (!wait) return null;
                const { wake } = at;
                await new Promise<void>((r) => { wake.push(r); });
            }
            this._held.set(name, { page, wake: [] });
            return () => this._free(name);
        };
    }
    private _free(name: string): void { const at = this._held.get(name); this._held.delete(name); at?.wake.forEach((w) => w()); }
    close(page: object): void { for (const [name, at] of [...this._held]) if (at.page === page) this._free(name); }
}

/** What one browser keeps. */
export class Disk {
    readonly rows = new Map<string, string>();
    readonly locks = new Locks();
    /** Reads and writes that never end. */
    mute = false;
    /** A read and a write take this long. */
    slow = 0;
    /** Set: every write fails. */
    broken = false;
    adapter(dead: () => boolean = () => false) {
        const wait = async (): Promise<void> => { if (this.mute) await new Promise(() => {}); if (this.slow) await settle(this.slow); };
        const read = (id: string): AparteConversation | null => { const row = this.rows.get(id); return row ? JSON.parse(row) as AparteConversation : null; };
        const put = (c: AparteConversation): void => { if (this.broken) throw new Error('the disk is full'); this.rows.set(c.id, JSON.stringify(c)); };
        return {
            loadAll: async () => { await wait(); return [...this.rows.values()].map((row) => JSON.parse(row) as AparteConversation); },
            loadMeta: async () => { await wait(); return [...this.rows.keys()].map((id) => { const { messages: _m, tree: _t, ...meta } = read(id)!; return meta; }); },
            loadFull: async (id: string) => { await wait(); return read(id); },
            save: async (c: AparteConversation) => { await wait(); if (!dead()) put(c); },
            update: async (id: string, change: (stored: AparteConversation | null) => AparteConversation | null) => {
                await wait();
                if (dead()) return;
                const next = change(read(id));
                if (next) put(next);
            },
            delete: async (id: string) => { await wait(); this.rows.delete(id); },
        };
    }
    read(id: string): AparteConversation { return JSON.parse(this.rows.get(id)!) as AparteConversation; }
    messages(id: string): AparteMessage[] { const c = this.read(id); return c.tree?.messages.map((n) => n.message) ?? c.messages; }
    call(id: string, toolCallId: string): AparteToolCallSegment | undefined {
        return this.messages(id).flatMap((m) => m.segments ?? []).find((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall.id === toolCallId) as AparteToolCallSegment | undefined;
    }
    said(id: string): unknown[] { return this.messages(id).map((m) => (m.role === 'user' ? m.content : words(m))); }
}

export type Turn = AparteStreamEvent[] | (() => ReadableStream);
/** A reply the test writes. */
export function open() {
    let out!: ReadableStreamDefaultController;
    const reply = {
        cut: false,
        turn: () => new ReadableStream({ start(c) { out = c; }, cancel() { reply.cut = true; } }),
        say: (text: string) => out.enqueue(says(text)),
        end: () => { out.enqueue({ type: 'done' }); out.close(); },
    };
    return reply;
}
export function configOf(turns: Turn[], requests: AparteChatRequest[] = []): AparteLogicConfig {
    const config = new AparteLogicConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(structuredClone(request));
            const turn = turns.shift() ?? [];
            if (typeof turn === 'function') return turn();
            return new ReadableStream({ start(c) { for (const event of [...turn, { type: 'done' }]) c.enqueue(event); c.close(); } });
        },
    } as never);
    return config;
}

export interface Page { readonly ran: string[]; readonly requests: AparteChatRequest[] }
export interface PageOptions extends Partial<AparteSessionOptions> {
    link?: AparteConversationLinkOptions;
    manager?: AparteConversationManager;
    /** Nobody reads this page: it cannot answer. */
    quiet?: boolean;
    /** What it can call. Absent: `pay`, which needs a yes. */
    tools?: (config: AparteLogicConfig, page: Page) => void;
    locks?: Locks;
}
export const payment = { name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true } as const;
/** Open a page on the disk. `close()` kills it: nothing it still does reaches the disk, and its locks go. */
export async function openPage(disk: Disk, turns: Turn[] = [], { link: linked, manager: given, quiet, tools, locks = disk.locks, ...options }: PageOptions = {}) {
    let dead = false;
    const requests: AparteChatRequest[] = [];
    const ran: string[] = [];
    const config = configOf(turns, requests);
    if (tools) tools(config, { ran, requests });
    else config.registerTool({ ...payment }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
    const manager = given ?? new AparteConversationManager(disk.adapter(() => dead) as never);
    if (!given) await manager.init();
    const me = {};
    const session = createChatSession({ config, ...options, ports: { lock: locks.for(me), ...options.ports } });
    const readers = new Set<() => void>();
    if (!quiet) session.subscribe(() => { for (const read of [...readers]) read(); });
    const link = linkConversation(session, manager, { onSaveError: () => {}, ...linked });
    return {
        session, link, manager, requests, ran,
        /** Settles once the snapshot is so. */
        until: (test: (now: AparteSessionSnapshot) => boolean) => new Promise<void>((resolve, reject) => {
            const late = setTimeout(() => { readers.delete(look); reject(new Error(`never: ${JSON.stringify(session.getSnapshot())}`)); }, 1500);
            const look = (): void => { if (test(session.getSnapshot())) { clearTimeout(late); readers.delete(look); resolve(); } };
            readers.add(look);
            look();
        }),
        close: () => { dead = true; locks.close(me); },
    };
}
/** A conversation saved before, with these words of the person in it. */
export const saved = (id: string, ...contents: string[]): string => JSON.stringify({
    id, title: id, createdAt: 1, updatedAt: 1, schemaVersion: 2,
    messages: contents.map((content, i) => ({ id: `${id}${i}`, role: 'user', content, timestamp: i + 1 })),
});
