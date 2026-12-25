/** A page with one chat, a manager on a store in memory, and replies driven by hand. */
import { expect, vi } from 'vitest';
import { AparteClient, AparteConfig, AparteConversationController, AparteConversationManager, attachConfig } from '../../../index.js';
import { conversationStatusOf, forgetConversationStatuses } from '../../conversation-status.js';

export const tick = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const until = <T>(run: () => T): Promise<T> => vi.waitFor(run, { timeout: 2000, interval: 5 });

export interface Reply {
    readonly request: { messages: { role: string; content: unknown }[]; modelId: string };
    readonly signal: AbortSignal | undefined;
    text(delta: string): Promise<void>;
    call(id: string, name: string, input?: object): Promise<void>;
    end(): Promise<void>;
    fail(message?: string): Promise<void>;
    cut: boolean;
    /** Any event of the stream, as it is. */
    put(event: object): Promise<void>;
}
export interface PageOptions { save?: number; manager?: object; client?: object; tools?: (config: AparteConfig) => void; disk?: Map<string, any>; host?: string; elicitation?: boolean; drafts?: boolean }

const open: (() => void)[] = [];
export function closePages(): void { for (const close of open.splice(0)) close(); document.body.replaceChildren(); forgetConversationStatuses(); }

let pages = 0;
export async function page(options: PageOptions = {}) {
    const n = ++pages;
    const disk = options.disk ?? new Map<string, any>();
    const saves: string[] = [];
    const adapter = {
        loadAll: async () => [...disk.values()].map((c) => structuredClone(c)),
        save: async (c: { id: string }) => { const copy = structuredClone(c); if (options.save) await tick(options.save); saves.push(c.id); disk.set(c.id, copy); },
        delete: async (id: string) => { disk.delete(id); },
    };
    const manager = new AparteConversationManager(adapter as never, options.manager as never);
    await manager.init();
    const config = new AparteConfig();
    const replies: Reply[] = [];
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }, { id: 'm2', name: 'M2' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setConversationManager(manager);
    config.setTransport({
        chat: async (_provider: unknown, request: any, _auth: unknown, how?: { signal?: AbortSignal }) => new ReadableStream({
            start(c) {
                const put = async (event: unknown): Promise<void> => { c.enqueue(event); await tick(0); await tick(0); };
                const reply: Reply = {
                    request: structuredClone(request), signal: how?.signal, cut: false, put,
                    text: (delta) => put({ type: 'text', delta }),
                    call: (id, name, input = {}) => put({ type: 'tool_use', id, name, input }),
                    async end() { try { c.enqueue({ type: 'done' }); c.close(); } catch { /* cut */ } await tick(); },
                    async fail(message = 'boom') { c.enqueue({ type: 'error', error: message }); try { c.close(); } catch { /* */ } await tick(); },
                };
                how?.signal?.addEventListener('abort', () => { reply.cut = true; });
                replies.push(reply);
            },
        }),
    } as never);
    options.tools?.(config);
    const chat = async (id: string) => {
        const el = document.createElement('aparte-chat') as HTMLElement & { viewport: any };
        el.id = id;
        if (options.elicitation !== false) el.append(document.createElement('aparte-elicitation'));
        document.body.append(el);
        attachConfig(el, config);
        await tick(5);
        if (options.elicitation !== false && !el.querySelector('aparte-elicitation')) el.append(document.createElement('aparte-elicitation'));
        const v = el.viewport;
        const controller = new AparteConversationController({
            hostId: id, host: el, getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
            clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t), setLoading: (on) => v.setLoading?.(on),
        }, { manager, ...(options.drafts ? { keepDrafts: true } : {}), onConversationCreated: (c) => created.push(c) });
        const created: string[] = [];
        const unbind = controller.bind();
        const composer = (): any => el.querySelector('aparte-composer');
        return {
            el, viewport: v, controller, unbind, created, composer,
            send: (content: string) => el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content, targetId: id } })),
            /** Enter during a reply. */
            type: (content: string) => { composer().setValue(content); composer().queue(); },
            open: (c: string | null) => controller.setConversationId(c),
            seen: (): string[] => v.getMessages().map(brief),
            screen: (): string => [...el.querySelectorAll('aparte-chat-bubble')].map((b) => b.textContent!.replace(/\s+/g, ' ').trim()).join(' // '),
            panel: (): string => el.querySelector('[data-aparte-panel]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
            press: (label: string): void => { const b = [...el.querySelectorAll('button')].find((x) => x.textContent!.trim() === label); if (!b) throw new Error('no button ' + label); b.click(); },
            stopShown: (): boolean => composer().getState().streaming as boolean,
        };
    };
    const events: string[] = [];
    const ears = ['start', 'done', 'aborted', 'error', 'paused', 'resumed'].map((name) => {
        const type = `aparte-message-${name}`;
        const ear = (e: Event): void => { events.push(name + ((e as CustomEvent).detail?.switched ? '*' : '')); };
        window.addEventListener(type, ear);
        return () => window.removeEventListener(type, ear);
    });
    const client = new AparteClient({ config, ...options.client });
    client.start();
    const a = await chat(options.host ?? `chat-${n}`);
    open.push(() => { client.stop(); a.unbind(); for (const off of ears) off(); });
    return { ...a, chat, client, config, manager, replies, disk, saves, events, status: (id: string) => conversationStatusOf(id),
        saved: (id: string): string[] => (disk.get(id)?.tree?.messages.map((x: any) => x.message) ?? disk.get(id)?.messages ?? []).map(brief) };
}

/** `u:question`, `a:text|<tool:status>`, with `!` when the page cut it, `~` while it is written. */
export function brief(m: any): string {
    const body = (m.segments ?? []).map((s: any) => (s.type === 'tool_call' ? `<${s.toolCall.name}:${s.status}>` : s.type === 'error' ? '<error>' : s.content)).join('|') || m.content || '';
    return `${m.role[0]}:${body}${m.interrupted ? `!${m.interrupted}` : ''}${m.isStreaming ? '~' : ''}`;
}

export type Page = Awaited<ReturnType<typeof page>>;
/** The nth request of the page, once it is made. */
export const nth = async (p: Page, n: number): Promise<Reply> => { await until(() => expect(p.replies.length).toBeGreaterThanOrEqual(n)); return p.replies[n - 1]!; };
/** Ask, and let the reply end. Returns the conversation. */
export async function asked(p: Page, text: string): Promise<string> {
    const n = p.replies.length + 1;
    p.send(text);
    const reply = await nth(p, n);
    await reply.text(`re ${text}`);
    await reply.end();
    await until(() => expect(p.controller.activeId).not.toBeNull());
    const id = p.controller.activeId!;
    await until(() => expect(p.saved(id).at(-1)).toBe(`a:re ${text}`));
    return id;
}
/** The store's writes wait until the function returned is called: a busy machine finds one that takes 80 ms already over. */
export function holdWrites(p: Page): () => void {
    const { adapter } = p.manager;
    const save = adapter.save.bind(adapter);
    let landed!: () => void;
    const held = new Promise<void>((resolve) => { landed = resolve; });
    adapter.save = async (c) => { await held; return save(c); };
    return landed;
}
