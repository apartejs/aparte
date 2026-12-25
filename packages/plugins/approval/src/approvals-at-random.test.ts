// @vitest-environment jsdom
/**
 * Approvals and ordinary gestures at random: two chats of a page, held as a wrapper holds them, one put behind a tab or hidden at
 * times, conversations opened and left, the mode switched, a yes for the call or for the conversation, a Stop, a store slow at
 * times. A command runs once at most, and never with nobody's word: a yes to it, a wider yes of its conversation, or the mode its
 * conversation is ruled under. What was asked and not answered is asked where its conversation shows.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteChatHost, AparteClient, AparteConfig, AparteConversationManager, sessionOf, type AparteMessage, type AparteWaitingApproval } from '@aparte/core';
import { setupApproval, type ApprovalController } from './approval.js';
import type { ApprovalMode } from './policy.js';

/** Those that found something once, and a few more. `APARTE_SEEDS=200` looks further, from `APARTE_FROM`. */
const SEEDS = process.env['APARTE_SEEDS'] ? Array.from({ length: Number(process.env['APARTE_SEEDS']) }, (_, i) => Number(process.env['APARTE_FROM'] ?? 1) + i) : [29, 49, 1, 2];
const STEPS = Number(process.env['APARTE_STEPS'] ?? 14);
const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
interface Reply { cut: boolean; over: boolean; conv: string | null; q: string; text(d: string): void; call(id: string, name: string, input: object): void; end(): void }
interface Call { id: string; conv: string; cmd: string; name: string; dead: string | null; modes: Set<ApprovalMode>; asked: boolean; yes: boolean; no: boolean; ran: number }

async function run(seed: number): Promise<{ trace: string[]; problems: string[] }> {
    const rand = rng(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const trace: string[] = [], problems: string[] = [], undo: (() => void)[] = [];
    const disk = new Map<string, any>();
    let held: Promise<void> | null = null, free: () => void = () => {};
    const answers = async (): Promise<void> => { if (held) await held; await tick(0); };
    const transacts = rand() < 0.5;
    const adapter: any = {
        loadAll: async () => { await answers(); return [...disk.values()].map((c) => structuredClone(c)); },
        save: async (c: any) => { const row = structuredClone(c); await answers(); disk.set(row.id, row); },
        delete: async (id: string) => { await answers(); disk.delete(id); },
    };
    if (transacts) adapter.update = async (id: string, change: (c: any) => any) => { await answers(); const next = change(structuredClone(disk.get(id) ?? null)); if (next) disk.set(id, structuredClone(next)); };
    if (rand() < 0.5) {
        adapter.loadMeta = async () => { await answers(); return [...disk.values()].map(({ messages: _m, tree: _t, ...meta }) => structuredClone(meta)); };
        adapter.loadFull = async (id: string) => { await answers(); return structuredClone(disk.get(id) ?? null); };
    }
    const manager = new AparteConversationManager(adapter, { saveWhileStreaming: false, ...(rand() < 0.25 ? { backgroundReplies: false } : {}) } as never);
    await manager.init();
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setConversationManager(manager);
    const calls = new Map<string, Call>(), wide = new Set<string>();
    for (const name of ['run_command', 'write_file']) config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} } }, async (call) => {
        const c = calls.get(call.id);
        if (!c) { problems.push(`unknown ${call.id} ran`); return { toolCallId: call.id, content: 'x' }; }
        c.ran++;
        const covered = wide.has(`${c.conv}|${c.name === 'write_file' ? c.name : c.cmd}`);
        const ruled = c.modes.has('auto') || (c.name === 'write_file' && c.modes.has('auto-edit'));
        if (!c.yes && !covered && !ruled) problems.push(`${c.id} (${c.cmd}) ran with nobody's word, modes ${[...c.modes].join()}`);
        if (c.no) problems.push(`${c.id} ran after a no`);
        return { toolCallId: call.id, content: `ok ${call.id}` };
    });
    const replies: Reply[] = [];
    config.setTransport({
        chat: async (_p: unknown, request: any, _a: unknown, how?: { signal?: AbortSignal }) => new ReadableStream({
            start(out) {
                // Two questions in a row go as one message.
                const q = String([...request.messages].reverse().find((m: any) => m.role === 'user')?.content ?? '').split(/\n+/).at(-1)!;
                const reply: Reply = {
                    cut: false, over: false, q, conv: null,
                    text: (delta) => { try { out.enqueue({ type: 'text', delta }); } catch { /* cut */ } },
                    call: (id, name, input) => { try { out.enqueue({ type: 'tool_use', id, name, input }); } catch { /* cut */ } },
                    end: () => { reply.over = true; try { out.enqueue({ type: 'done' }); out.close(); } catch { /* cut */ } },
                };
                how?.signal?.addEventListener('abort', () => { reply.cut = true; });
                replies.push(reply);
            },
        }),
    } as never);
    const approval: ApprovalController = setupApproval({ classify: { exec: ['run_command'], write: ['write_file'] }, remember: true }, config);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop(), () => approval.dispose());

    const chatOf = (id: string) => {
        const el = document.createElement('div');
        el.id = id;
        el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport');
        (el as any).viewport = viewport;
        const composer = document.createElement('aparte-composer');
        composer.setAttribute('target', id);
        el.append(viewport, composer, document.createElement('aparte-elicitation'));
        const slot = document.createElement('section');
        document.body.append(slot);
        slot.append(el);
        const state = { list: [] as AparteMessage[] };
        const host = new AparteChatHost({
            hostId: id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
            afterRender: (f: () => void) => { queueMicrotask(f); }, onMessagesChange: () => {}, resetComposer: () => {},
        } as never, { config });
        let off: (() => void) | null = host.bind();
        undo.push(() => off?.());
        return { id, el, host, slot, get aside() { return !el.isConnected; }, get hidden() { return off === null; }, setOff: (f: (() => void) | null) => { off = f; }, off: () => { off?.(); off = null; } };
    };
    const chats = [chatOf('one'), chatOf('two')];
    const openId = (c: typeof chats[number]): string | null => (c.host as any).conversationController?.activeId ?? (c.host as any).conversationController?.pendingId ?? null;
    const convOf = new Map<string, string | null>(); // by question
    /** The mode each conversation is ruled under: the switch on screen, the one it was left in elsewhere. */
    const left = new Map<string, ApprovalMode>();
    const onScreen = (conv: string): boolean => chats.some((c) => !c.aside && !c.hidden && openId(c) === conv);
    const convs = new Set<string>();
    const modeOf = (conv: string): ApprovalMode => (onScreen(conv) ? approval.getMode() : left.get(conv) ?? approval.getMode());
    const see = (before: ApprovalMode): void => {
        for (const c of chats) { const id = openId(c); if (id) convs.add(id); }
        for (const conv of convs) { if (onScreen(conv)) left.delete(conv); else if (!left.has(conv)) left.set(conv, before); }
        for (const call of calls.values()) if (!call.ran && !call.dead) call.modes.add(modeOf(call.conv));
    };
    const names = new Map<string, string>();
    const name = (id: string | null): string => (id === null ? 'new' : names.get(id) ?? (names.set(id, `c${names.size + 1}`), names.get(id)!));
    let n = 0;
    const waitingIn = (c: typeof chats[number]) => (sessionOf(c.el)?.getSnapshot().waiting ?? []) as readonly AparteWaitingApproval[];
    const visible = (): typeof chats => chats.filter((c) => !c.aside && !c.hidden);
    const kill = (conv: string | null, why: string): void => { for (const c of calls.values()) if (c.conv === conv && !c.ran && !c.no && !c.dead) c.dead = why; };
    const match = (): void => { for (const r of replies) if (r.conv === null) r.conv = convOf.get(r.q) ?? null; };
    const live = (): Reply[] => replies.filter((r) => !r.cut && !r.over && r.conv !== null);
    const background = (): boolean => manager.backgroundReplies;
    const steps: Record<string, () => Promise<void> | void> = {
        async send() {
            const c = pick(visible()); if (!c) return;
            const before = openId(c);
            if (before !== null && c.host.getMessages().length === 0) return; // being read
            const q = `q${++n}`;
            trace.push(`${c.id}: send ${q} in ${name(before)}`);
            kill(before, `a new message, ${q}`);
            c.el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: q, targetId: c.id } }));
            const conv = openId(c);
            if (conv) { convs.add(conv); convOf.set(q, conv); }
            for (let i = 0; i < 20 && !replies.some((r) => r.q === q); i++) await tick(1);
            match();
        },
        text() { const r = live().at(-1); if (!r) return; trace.push(`text in ${name(r.conv)}`); r.text(`w${++n} `); },
        async call() {
            const r = pick(live()); if (!r) return;
            const many = rand() < 0.35 ? 2 : 1;
            for (let i = 0; i < many; i++) {
                const id = `t${++n}`, isWrite = rand() < 0.3, cmd = pick(['test', 'publish']);
                const call: Call = { id, conv: r.conv!, cmd, name: isWrite ? 'write_file' : 'run_command', dead: null, modes: new Set(), asked: false, yes: false, no: false, ran: 0 };
                calls.set(id, call);
                call.modes.add(modeOf(call.conv));
                trace.push(`${name(r.conv)}: calls ${call.name}(${cmd}) ${id}, ruled ${modeOf(call.conv)}`);
                r.call(id, call.name, isWrite ? { path: cmd } : { cmd });
            }
            r.end();
            await tick(2);
            match();
            for (const x of replies) if (x.conv === null) x.conv = r.conv;
        },
        async end() { const r = live().at(-1); if (!r) return; trace.push(`end in ${name(r.conv)}`); r.end(); await tick(2); },
        async answer() {
            const c = pick(visible()); if (!c) return;
            const [w] = waitingIn(c); if (!w) return;
            const call = calls.get(w.id); if (!call) return;
            const how = pick(['yes', 'yes', 'wide', 'wide', 'no']);
            trace.push(`${c.id}: ${how} to ${w.id}`);
            if (how === 'no') { call.no = true; for (const o of calls.values()) if (o.conv === call.conv && o !== call && !o.ran && !o.yes) o.dead ??= `behind the no to ${w.id}`; }
            else { call.yes = true; if (how === 'wide' && w.scopes?.length) wide.add(`${call.conv}|${call.name === 'write_file' ? call.name : call.cmd}`); }
            void sessionOf(c.el)!.answer(w.id, how === 'no' ? { action: 'decline' } : { action: 'accept', ...(how === 'wide' && w.scopes?.length ? { scope: w.scopes[0]!.id } : {}) });
            await tick(2);
            match();
            for (const x of replies) if (x.conv === null) x.conv = call.conv;
        },
        async open() {
            const c = pick(visible()); if (!c) return;
            // Not one another chat shows: that one is `the-other-goes-on-elsewhere`.
            const all = manager.conversations.map((x) => x.id).filter((id) => !chats.some((o) => o !== c && openId(o) === id)), to = rand() < 0.25 ? null : pick(all) ?? null;
            const from = openId(c);
            trace.push(`${c.id}: open ${name(to)}, from ${name(from)}`);
            void c.host.setConversationId(to);
            await tick(pick([0, 4]));
        },
        async aside() {
            const c = pick(chats); if (c.hidden) return;
            if (c.aside) { trace.push(`${c.id}: back from behind its tab`); c.slot.append(c.el); }
            else { trace.push(`${c.id}: behind a tab`); c.el.remove(); }
            await tick(pick([0, 4]));
        },
        async hide() {
            const c = pick(chats); if (c.aside) return;
            if (c.hidden) { trace.push(`${c.id}: shown again`); c.setOff(c.host.bind()); }
            else { trace.push(`${c.id}: hidden`); c.off(); }
            await tick(pick([0, 4]));
        },
        mode() { if (!visible().length) return; const m = pick(['ask', 'ask', 'auto', 'auto-edit'] as const); trace.push(`the switch: ${m}`); approval.setMode(m); },
        async stop() {
            const c = pick(visible()); if (!c || rand() < 0.5) return;
            const conv = openId(c);
            trace.push(`${c.id}: Stop, in ${name(conv)}`);
            window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: c.id } }));
            kill(conv, 'a Stop');
            await tick(2);
        },
        hold() { if (held) return; trace.push('the store is slow'); held = new Promise((r) => { free = r; }); },
        release() { if (!held) return; trace.push('the store answers'); held = null; free(); },
        async wait() { trace.push('…'); await tick(12); },
    };
    const weights: [string, number][] = [['send', 5], ['text', 2], ['call', 7], ['end', 1], ['answer', 6], ['open', 5], ['aside', 3], ['hide', 2], ['mode', 3], ['stop', 1], ['hold', 1], ['release', 2], ['wait', 3]];
    const bag = weights.flatMap(([k, w]) => Array<string>(w).fill(k));
    await steps['send']!();
    for (let i = 0; i < STEPS; i++) {
        const before = approval.getMode();
        await steps[pick(bag)]!();
        see(before);
        await tick(pick([0, 1, 3]));
        see(approval.getMode());
    }
    trace.push('— the end —');
    held = null; free();
    await tick(30);
    see(approval.getMode());
    // Everything comes back on the screen, conversation by conversation.
    for (const c of chats) { if (c.hidden) c.setOff(c.host.bind()); if (c.aside) c.slot.append(c.el); }
    await tick(20);
    see(approval.getMode());
    const [one, two] = chats as [typeof chats[number], typeof chats[number]];
    await two.host.setConversationId(null);
    await tick(10);
    for (const conv of convs) {
        await one.host.setConversationId(conv);
        await tick(25);
        see(approval.getMode());
        const asks = waitingIn(one).map((w) => w.id);
        const open = [...calls.values()].filter((c) => c.conv === conv && !c.ran && !c.no && !c.dead);
        if (open.length === 0) continue;
        const first = open[0]!;
        // Ruled to run with no question, and cut by the page before the store answered: it did not run, and says that it may have (noted apart).
        if ([...first.modes].some((m) => m === 'auto' || (m === 'auto-edit' && first.name === 'write_file')) || wide.has(`${conv}|${first.name === 'write_file' ? first.name : first.cmd}`)) continue;
        if (!asks.includes(first.id) && first.ran === 0 && open.every((o) => o.ran === 0)) problems.push(`${first.id} (${first.name} ${first.cmd}) of ${name(conv)} neither ran nor is asked; asked: ${asks.join()}; yes ${first.yes}; modes ${[...first.modes].join()}; shown ${JSON.stringify(one.host.getMessages().at(-1)?.segments?.map((s: any) => [s.id, s.status, s.abortCause, s.approved]))}`);
    }
    for (const c of calls.values()) if (c.ran > 1) problems.push(`${c.id} ran ${c.ran} times`);
    trace.push(`background replies ${background()}, transactions ${transacts}`);
    if (process.env['APARTE_DEBUG']) for (const conv of convs) trace.push(`${name(conv)} on disk: ${JSON.stringify(disk.get(conv)?.messages?.map((m: any) => [m.role, m.content, m.status, m.interrupted, m.segments?.map((s: any) => [s.id.slice(0, 8), s.type, s.status, s.abortCause, s.content, s.queued, s.approved, s.mayHaveRun])]))}`);
    if (process.env['APARTE_DEBUG']) trace.push(`replies: ${JSON.stringify(replies.map((r) => [r.q, name(r.conv), r.cut, r.over]))}`);
    for (const u of undo.splice(0).reverse()) u();
    document.body.replaceChildren();
    return { trace, problems };
}

it('a command runs once, after somebody’s word, and what nobody answered is asked', async () => {
    const bad: string[] = [];
    for (const seed of SEEDS) {
        const { trace, problems } = await run(seed);
        if (problems.length) bad.push(`seed ${seed}\n  ${[...new Set(problems)].slice(0, 4).join('\n  ')}\n    ${trace.join('\n    ')}`);
    }
    expect(bad.sort((a, b) => a.length - b.length).slice(0, 5).join('\n\n')).toBe('');
}, 30_000 + SEEDS.length * 5_000);
