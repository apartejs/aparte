// @vitest-environment jsdom
/**
 * A server's loop that pauses, on approvals and on tools of the page, and ordinary gestures at random: a chat put behind a tab or
 * hidden, a conversation opened and left, a Stop, a reload, a store slow at times. A ticket is answered once at most; a tool of
 * the page runs once at most; what the server was never told is asked where its conversation shows, unless the person went on.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { sessionOf, AparteConfig } from '../../../index.js';
import { AparteChatHost } from '../../../host/aparte-chat-host.js';
import { AparteClient } from '../../../client/aparte-client.js';
import { AparteConversationManager } from '../../conversation-manager.js';
import type { AparteMessage } from '../../../types/models.js';

/** Those that found something once, and a few more. `APARTE_SEEDS=200` looks further, from `APARTE_FROM`. */
const SEEDS = process.env['APARTE_SEEDS'] ? Array.from({ length: Number(process.env['APARTE_SEEDS']) }, (_, i) => Number(process.env['APARTE_FROM'] ?? 1) + i) : [2, 9, 21, 23, 53, 1];
const STEPS = Number(process.env['APARTE_STEPS'] ?? 16);
const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
interface Pause { ticket: string; conv: string | null; q: string; calls: { id: string; reason: 'approval' | 'external'; agent?: string }[]; answers: Record<string, any>[]; dead: string | null }

/** The locks of one browser: a page that dies gives back its own. */
const taken = new Map<string, object>();
let tab: object = {};
Object.defineProperty(globalThis.navigator, 'locks', { configurable: true, value: {
    async request(name: string, { ifAvailable }: { ifAvailable?: boolean }, body: (lock: unknown) => unknown) {
        if (ifAvailable && taken.has(name)) return body(null);
        while (taken.has(name)) await new Promise((r) => { setTimeout(r, 1); });
        const mine = tab;
        taken.set(name, mine);
        try { return await body({}); } finally { if (taken.get(name) === mine) taken.delete(name); }
    },
} });

async function run(seed: number): Promise<{ trace: string[]; problems: string[] }> {
    taken.clear(); tab = {};
    const rand = rng(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const trace: string[] = [], problems: string[] = [];
    const disk = new Map<string, any>();
    let held: Promise<void> | null = null, free: () => void = () => {};
    const wait = async (): Promise<void> => { if (held) await held; await tick(0); };
    const pauses: Pause[] = [], ran = new Map<string, number>(), convOf = new Map<string, string | null>();
    const yes = new Set<string>(), no = new Set<string>();
    let n = 0;
    const slowTools = rand() < 0.4;

    /** One tab: its manager and its config, whatever its routes. */
    const openTab = async () => {
        const life = { dead: false };
        const adapter: any = {
            loadAll: async () => [...disk.values()].map((c) => structuredClone(c)),
            save: async (c: any) => { const row = structuredClone(c); await wait(); if (life.dead) return new Promise(() => {}); disk.set(row.id, row); return undefined; },
            delete: async (id: string) => { await wait(); disk.delete(id); },
            update: async (id: string, change: (c: any) => any) => { await wait(); if (life.dead) return new Promise(() => {}); const next = change(structuredClone(disk.get(id) ?? null)); if (next) disk.set(id, structuredClone(next)); return undefined; },
        };
        const manager = new AparteConversationManager(adapter, { saveWhileStreaming: false } as never);
        await manager.init();
        const config = new AparteConfig();
        config.setConversationManager(manager);
        return { life, manager, config };
    };
    const openPage = ({ life, manager, config }: Awaited<ReturnType<typeof openTab>>, first: string | null = null) => {
        const gone = { at: false };
        config.registerTool({ name: 'browse', description: 'x', inputSchema: { type: 'object', properties: {} } }, async (call) => {
            if (life.dead) return new Promise(() => {}) as never;
            ran.set(call.id, (ran.get(call.id) ?? 0) + 1);
            if (slowTools) await tick(8);
            return { toolCallId: call.id, content: `saw ${call.id}` };
        });
        const streamRunner = async (o: any) => {
            const emit = (e: object): void => { if (!o.signal.aborted && !life.dead) o.emitter(e); };
            emit({ type: 'run-start' });
            if (process.env['APARTE_DEBUG']) trace.push(`      (server run, deferral ${JSON.stringify(o.deferral?.token)}, aborted ${o.signal.aborted}, dead ${life.dead})`);
            if (o.deferral) {
                const p = pauses.find((x) => x.ticket === o.deferral.token);
                if (!p) { problems.push(`an unknown ticket ${String(o.deferral.token)}`); return undefined; }
                p.answers.push(o.deferral.outcomes);
                await tick(pick([0, 3]));
                for (const c of p.calls) {
                    const out = o.deferral.outcomes[c.id];
                    if (c.agent) continue;
                    if (out?.kind === 'result') emit({ type: 'tool-resolved', toolCallId: c.id, result: out.content });
                    else if (out?.approved && c.reason === 'approval') emit({ type: 'tool-resolved', toolCallId: c.id, result: `done ${c.id}` });
                    else emit({ type: 'tool-rejected', toolCallId: c.id, reason: 'no', by: 'person' });
                }
                if (rand() < 0.6) { emit({ type: 'text-delta', delta: `after ${p.ticket}. ` }); emit({ type: 'run-done' }); return undefined; }
            }
            const q = String([...o.baseRequest.messages].reverse().find((m: any) => m.role === 'user')?.content ?? '').split(/\n+/).at(-1)!;
            await tick(pick([0, 3]));
            if (o.signal.aborted || life.dead) return undefined;
            const calls: Pause['calls'] = Array.from({ length: pick([1, 1, 2]) }, () => ({ id: `s${++n}`, reason: pick(['approval', 'external'] as const), ...(rand() < 0.3 ? { agent: `agent-${n}` } : {}) }));
            const ticket = `T${++n}`;
            const p: Pause = { ticket, q, conv: convOf.get(q) ?? null, calls, answers: [], dead: null };
            pauses.push(p);
            trace.push(`      (server: ${ticket} waits for ${calls.map((c) => `${c.id}:${c.reason}${c.agent ? ' of a sub-agent' : ''}`).join(', ')})`);
            for (const c of calls) {
                if (c.agent) { emit({ type: 'agent-start', agentId: c.agent, name: 'Buyer' }); continue; }
                emit({ type: 'tool-start', toolCallId: c.id, name: c.reason === 'external' ? 'browse' : 'pay', input: { n: c.id } });
                if (c.reason === 'approval') emit({ type: 'tool-awaiting-approval', toolCallId: c.id, name: 'pay', input: { n: c.id } });
            }
            emit({ type: 'run-suspended', ticket, pending: calls.map((c) => ({ toolCallId: c.id, name: c.reason === 'external' ? 'browse' : 'pay', input: { n: c.id }, reason: c.reason, ...(c.agent ? { agentId: c.agent } : {}) })) });
            return undefined;
        };
        const client = new AparteClient({ config, streamRunner: streamRunner as never });
        const el = document.createElement('div');
        el.id = `s-${++n}`;
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport');
        (el as any).viewport = viewport;
        const composer = document.createElement('aparte-composer');
        composer.setAttribute('target', el.id);
        el.append(viewport, composer, document.createElement('aparte-elicitation'));
        document.body.append(el);
        const state = { list: [] as AparteMessage[] };
        const host = new AparteChatHost({
            hostId: el.id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
            afterRender: (f: () => void) => { queueMicrotask(f); }, onMessagesChange: () => {}, resetComposer: () => {},
        } as never, { config, conversationId: first });
        // As React: the chat's effects before those of the page that holds it.
        let off: (() => void) | null = host.bind();
        client.start();
        void gone;
        return {
            el, host, manager, client,
            openId: (): string | null => (host as any).conversationController?.activeId ?? (host as any).conversationController?.pendingId ?? null,
            waiting: () => sessionOf(el)?.getSnapshot().waiting ?? [],
            hidden: () => off === null, hide: () => { off?.(); off = null; }, show: () => { off = host.bind(); },
            /** `kill`: the process dies, nothing more of it reaches the disk. Else a page that closes as it should. */
            close: (kill: boolean) => { if (kill) { life.dead = true; for (const [k, by] of [...taken]) if (by === tab) taken.delete(k); } el.remove(); client.stop(); off?.(); off = null; },
        };
    };
    /* EARS */
    if (process.env['APARTE_DEBUG']) for (const t of ['start', 'paused', 'resumed', 'done', 'aborted', 'error']) window.addEventListener(`aparte-message-${t}`, (e) => trace.push(`      (${t}${(e as CustomEvent).detail?.switched ? '*' : ''} ${String((e as CustomEvent).detail?.targetId)} ${String((e as CustomEvent).detail?.messageId).slice(0, 4)})`));
    let browserTab = await openTab(), p = openPage(browserTab);
    const convs = new Set<string>(), names = new Map<string, string>();
    const name = (id: string | null): string => (id === null ? 'new' : names.get(id) ?? (names.set(id, `c${names.size + 1}`), names.get(id)!));
    const onScreen = (): boolean => p.el.isConnected && !p.hidden();
    const kill = (conv: string | null, why: string): void => { for (const x of pauses) if (x.conv === conv && !x.answers.length) x.dead ??= why; };
    const steps: Record<string, () => Promise<void> | void> = {
        async send() {
            if (!onScreen()) return;
            const before = p.openId();
            if (before !== null && p.host.getMessages().length === 0) return;
            const q = `q${++n}`;
            trace.push(`send ${q} in ${name(before)}`);
            kill(before, `a new message, ${q}`);
            p.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: q, targetId: p.el.id } }));
            const conv = p.openId();
            convOf.set(q, conv);
            if (conv) convs.add(conv);
            await tick(pick([0, 6]));
        },
        async answer() {
            if (!onScreen()) return;
            const [w] = p.waiting();
            if (!w) return;
            const how = pick(['yes', 'yes', 'no']);
            trace.push(`${how} to ${w.id}`);
            (how === 'yes' ? yes : no).add(w.id);
            void sessionOf(p.el)!.answer(w.id, how === 'yes' ? { action: 'accept' } : { action: 'decline' });
            await tick(pick([0, 1, 4]));
        },
        async open() {
            if (!onScreen()) return;
            const to = rand() < 0.3 ? null : pick(p.manager.conversations.map((c) => c.id)) ?? null;
            trace.push(`open ${name(to)}, from ${name(p.openId())}`);
            void p.host.setConversationId(to);
            await tick(pick([0, 5]));
        },
        async aside() { if (p.hidden()) return; if (p.el.isConnected) { trace.push('behind a tab'); p.el.remove(); } else { trace.push('back from behind its tab'); document.body.append(p.el); } await tick(pick([0, 5])); },
        async hide() { if (!p.el.isConnected) return; if (p.hidden()) { trace.push('shown again'); p.show(); } else { trace.push('hidden'); p.hide(); } await tick(pick([0, 5])); },
        /** The page dies, and is opened again. */
        async reload() {
            const id = p.openId();
            trace.push(`the page dies, and opened again on ${name(id)}`);
            p.close(true);
            for (const x of pauses) if (!x.answers.length && !JSON.stringify([...disk.values()]).includes(`"${x.ticket}"`)) x.dead ??= 'the page died before it was written';
            await tick(pick([0, 6]));
            tab = {};
            if (held) { held = null; free(); await tick(6); }
            browserTab = await openTab();
            p = openPage(browserTab, id);
            await tick(pick([0, 5]));
        },
        /** Another route of the app, on the same conversation: the first page unmounts and the second mounts, in one breath or nearly. */
        async route() {
            const id = p.openId(), at = pick([null, null, 0, 5]);
            trace.push(`another page takes its place, on ${name(id)}${at === null ? ', in the same breath' : ` ${at} ms later`}`);
            p.close(false);
            if (at !== null) await tick(at);
            p = openPage(browserTab, id);
            await tick(pick([0, 5]));
        },
        async stop() { if (!onScreen() || rand() < 0.6) return; const conv = p.openId(); trace.push(`Stop, in ${name(conv)}`); window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: p.el.id } })); kill(conv, 'a Stop'); await tick(2); },
        hold() { if (held) return; trace.push('the store is slow'); held = new Promise((r) => { free = r; }); },
        release() { if (!held) return; trace.push('the store answers'); held = null; free(); },
        async wait() { trace.push('…'); await tick(12); },
    };
    const weights: [string, number][] = [['send', 4], ['answer', 8], ['open', 4], ['aside', 2], ['hide', 3], ['reload', 1], ['route', 3], ['stop', 1], ['hold', 2], ['release', 3], ['wait', 4]];
    const bag = weights.flatMap(([k, w]) => Array<string>(w).fill(k));
    await steps['send']!();
    for (let i = 0; i < STEPS; i++) {
        await steps[pick(bag)]!();
        for (const c of p.manager.conversations) convs.add(c.id);
        await tick(pick([0, 1, 3]));
    }
    trace.push('— the end —');
    held = null; free();
    await tick(40);
    if (p.hidden()) p.show();
    if (!p.el.isConnected) document.body.append(p.el);
    await tick(20);
    for (const x of pauses) if (x.answers.length > 1) problems.push(`${x.ticket} was answered ${x.answers.length} times: ${JSON.stringify(x.answers)}`);
    for (const [id, times] of ran) if (times > 1) problems.push(`the page's tool of ${id} ran ${times} times`);
    for (const x of pauses) for (const c of x.calls) {
        const out = x.answers[0]?.[c.id];
        if (out && c.reason === 'approval' && out.kind === 'decision' && out.by !== 'earlier-refusal' && out.by !== 'earlier-failure') {
            if (out.approved && !yes.has(c.id)) problems.push(`the server was told yes to ${c.id}, and nobody said it`);
            if (!out.approved && !no.has(c.id)) problems.push(`the server was told no to ${c.id}, and nobody said it`);
        }
    }
    // Conversation by conversation: what the server was not told is asked, or its tool runs.
    for (const conv of convs) {
        if (!p.manager.conversations.some((c) => c.id === conv)) continue;
        await p.host.setConversationId(null);
        await tick(8);
        await p.host.setConversationId(conv);
        await tick(20);
        // A tool of the page may still be at work: until somebody is asked, or nothing is under way.
        for (let i = 0; i < 80 && (p.host as any)._store.busy && p.waiting().length === 0; i++) await tick(10);
        if (process.env['APARTE_DEBUG']) { const store = (p.host as any)._store; const k = store.keeper; trace.push(`stuck: ${JSON.stringify({ id: k?._id, creating: k?._creating !== null, loading: k?.loading, behind: k?._behind, busy: store.busy, writers: store._writers.size, running: [...(store._writers as Set<any>)].map((w) => ({ resuming: [...(w._resuming ?? [])], live: w._live?.size, silent: w._silent, flight: [...(w._turnsInFlight ?? [])], lost: [...(w._lost ?? [])] })), writing: [...((p.manager as any)._writing?.keys?.() ?? [])], going: [...((p.manager as any)._going ?? [])], owed: [...((p.manager as any)._owed?.keys?.() ?? [])] })}`); }
        const last = pauses.filter((x) => x.conv === conv && !x.dead).at(-1);
        if (!last || last.answers.length > 0 || pauses.filter((x) => x.conv === conv).at(-1) !== last) continue;
        const asks = p.waiting().map((w) => w.id);
        const open = last.calls.filter((c) => c.reason === 'approval');
        if (!open.some((c) => asks.includes(c.id))) problems.push(`${last.ticket} (${last.calls.map((c) => `${c.id}:${c.reason}`).join()}) of ${name(conv)} was never answered, and nothing is asked; shown ${JSON.stringify(p.host.getMessages().at(-1)?.segments?.map((s: any) => [s.id, s.status, s.abortCause, s.deferred]))}`);
    }
    for (const x of pauses) if (x.answers.length > 1) problems.push(`${x.ticket} was answered ${x.answers.length} times`);
    for (const [id, times] of ran) if (times > 1) problems.push(`the page's tool of ${id} ran ${times} times`);
    if (process.env['APARTE_DEBUG']) for (const conv of convs) trace.push(`${name(conv)} on disk: ${JSON.stringify(disk.get(conv)?.messages?.map((m: any) => [m.role, m.content, m.status, m.interrupted, m.segments?.map((s: any) => [s.id.slice(0, 8), s.type, s.status, s.abortCause, s.content, s.deferred])]))}`);
    p.close(false);
    document.body.replaceChildren();
    await tick(5);
    return { trace, problems };
}

it('a ticket is answered once, a tool of the page runs once, and what the server was not told is asked', async () => {
    const bad: string[] = [];
    for (const seed of SEEDS) {
        const { trace, problems } = await run(seed);
        if (problems.length) bad.push(`seed ${seed}\n  ${[...new Set(problems)].slice(0, 4).join('\n  ')}\n    ${trace.join('\n    ')}`);
    }
    expect(bad.sort((a, b) => a.length - b.length).slice(0, 5).join('\n\n')).toBe('');
}, 30_000 + SEEDS.length * 5_000);
