// @vitest-environment jsdom
/**
 * Ordinary gestures at random, on a store that is slow at times: messages, replies, questions, conversations opened and left, a
 * chat let go of and taken back. What was said in the open conversation is on the screen, and on the disk in the end; a
 * question nobody answered is asked again by the next page; what waited is sent, or in the field; a tool runs once, after a yes.
 *
 * The seeds are always the same ones, so a red is found again: it prints its seed and the gestures that lead to it. To look
 * further: `APARTE_SEEDS=300 APARTE_FROM=1000 pnpm -C packages/core exec vitest run gestures-at-random`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationController, type AparteConfig } from '../../../index.js';
import { closePages, page, tick, type Reply } from './bench.js';
import { nameOf, reachable } from '../../../__tests__/role-hooks.js';

const FROM = Number(process.env['APARTE_FROM'] ?? 1), STEPS = 10;
/** The first five each lost something once. */
const SEEDS = process.env['APARTE_SEEDS'] ? Array.from({ length: Number(process.env['APARTE_SEEDS']) }, (_, i) => FROM + i) : [37, 75, 102, 211, 233, 1, 2, 3, 4, 5, 6];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
interface Said { q: string; conv: string | null; words: string[]; reply?: Reply | undefined; over: boolean }
const tools = (ran: Map<string, number>) => (config: AparteConfig): void => {
    config.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => {
        const id = String((call.input as { n?: string }).n);
        ran.set(id, (ran.get(id) ?? 0) + 1);
        return { toolCallId: call.id, content: `gave_${id}` };
    });
};

async function run(seed: number): Promise<{ trace: string[]; problems: string[] }> {
    const rand = rng(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const trace: string[] = [], problems: string[] = [];
    const kind = pick(['list', 'split', 'update']);
    const ran = new Map<string, number>(), yes = new Set<string>(), asks = new Map<string, { conv: string; dead: boolean }>();
    const p = await page({ manager: { saveWhileStreaming: rand() < 0.3 ? 5 : false }, tools: tools(ran) });
    trace.push(`store ${kind}`);
    const adapter = p.manager.adapter as any;
    const { disk } = p;
    let held: Promise<void> | null = null, free: () => void = () => {};
    const answers = async (): Promise<void> => { if (held) await held; await tick(0); };
    adapter.save = async (c: any) => { const row = structuredClone(c); await answers(); disk.set(row.id, row); };
    if (kind === 'split') {
        adapter.loadMeta = async () => { const rows = [...disk.values()].map(({ messages: _m, tree: _t, ...meta }) => structuredClone(meta)); await answers(); return rows; };
        adapter.loadFull = async (id: string) => { await answers(); return structuredClone(disk.get(id) ?? null); };
    }
    if (kind === 'update') adapter.update = async (id: string, change: (c: any) => any) => { await answers(); const next = change(structuredClone(disk.get(id) ?? null)); if (next) disk.set(id, structuredClone(next)); };
    const chat = { ...p, c: p.controller, off: p.unbind } as any;
    const all: Said[] = [], waits: { q: string; conv: string | null }[] = [];
    let n = 0;
    const openId = (): string | null => chat.c.activeId ?? chat.c.pendingId;
    const names = new Map<string, string>();
    const name = (id: string | null): string => (id === null ? 'new' : names.get(id) ?? (names.set(id, `c${names.size + 1}`), names.get(id)!));
    const known = (): string[] => p.manager.conversations.map((c) => c.id);
    const live = (): Said[] => all.filter((s) => s.reply && !s.over && !s.reply.cut);
    const match = async (): Promise<void> => {
        for (const w of [...waits]) if (p.replies.some((r) => new RegExp(`(\\\\n|\\b)${w.q}\\b`).test(JSON.stringify(r.request.messages)))) waits.splice(waits.indexOf(w), 1);
        for (const s of all) {
            const mine = p.replies.filter((r) => [...r.request.messages].reverse().find((m) => m.role === 'user')?.content === s.q).at(-1);
            if (mine && mine !== s.reply) { s.reply = mine; s.over = false; }
        }
    };
    const steps: Record<string, () => Promise<void> | void> = {
        async send() {
            if (chat.viewport.getMessages().length === 0 && openId() !== null) return; // being read
            const q = `q${++n}`;
            chat.send(q);
            const conv = openId();
            trace.push(`send ${q} in ${name(conv)}`);
            for (const a of asks.values()) if (a.conv === conv) a.dead = true;
            const said: Said = { q, conv, words: [], over: false };
            all.push(said);
            for (let i = 0; i < 25 && !said.reply; i++) { await tick(1); await match(); }
        },
        wait1() {
            if (!chat.stopShown() || openId() === null) return;
            const q = `w${++n}`;
            trace.push(`type ${q}, which waits, in ${name(openId())}`);
            waits.push({ q, conv: openId() });
            // After what the field holds already, as a person does.
            chat.type([chat.composer().value, q].filter(Boolean).join(' '));
        },
        async text() { const s = live().at(-1); if (!s) return; const w = `x${s.q}_${s.words.length}`; await s.reply!.text(`${w} `); if (!s.reply!.cut) s.words.push(w); trace.push(`text ${w}`); },
        async end() { const s = live().at(-1); if (!s) return; s.over = true; trace.push(`end of ${s.q}`); await s.reply!.end(); await match(); },
        async call() {
            const s = live().at(-1); if (!s || s.conv === null) return;
            const id = `t${++n}`;
            trace.push(`${s.q}'s reply asks for pay ${id}`);
            await s.reply!.call(id, 'pay', { n: id });
            if (s.reply!.cut) return;
            asks.set(id, { conv: s.conv, dead: false });
            s.over = true;
            await s.reply!.end();
            await match();
        },
        approve() {
            const b = reachable(chat.el, 'button').find((x) => nameOf(x) === 'Approve');
            if (!b) return;
            const id = /(t\d+)/.exec(chat.el.querySelector('[data-aparte-panel]')?.textContent ?? '')?.[1] ?? '?';
            trace.push(`approve ${id}`);
            yes.add(id); asks.delete(id);
            b.click();
        },
        async newChat() { trace.push('new chat'); await Promise.race([chat.c.setConversationId(null), tick(15)]); },
        async other() { const ids = known(); if (!ids.length) return; const id = pick(ids); trace.push(`open ${name(id)}`); await Promise.race([chat.c.setConversationId(id), tick(15)]); },
        hold() { if (held) return; trace.push('the store is slow'); held = new Promise((r) => { free = r; }); },
        release() { if (!held) return; trace.push('the store answers'); held = null; free(); },
        async back() {
            const id = openId(), v = chat.viewport;
            trace.push(`let go of, and taken back on ${name(id)}`);
            chat.off();
            await tick(pick([0, 5]));
            chat.c = new AparteConversationController({
                hostId: chat.el.id, host: chat.el, getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
                clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t), setLoading: (on) => v.setLoading?.(on),
            }, { manager: p.manager });
            chat.off = chat.c.bind();
            await Promise.race([chat.c.setConversationId(id), tick(15)]);
        },
        init() { trace.push('init again'); void p.manager.init().catch(() => {}); },
        async wait() { await tick(12); trace.push('…'); await match(); },
    };
    const weights: [string, number][] = [['send', 4], ['wait1', 3], ['text', 5], ['end', 3], ['call', 3], ['approve', 2], ['newChat', 2], ['other', 4], ['hold', 2], ['release', 2], ['back', 2], ['init', 1], ['wait', 3]];
    const bag = weights.flatMap(([k, w]) => Array<string>(w).fill(k));
    const screen = (): void => {
        const id = openId();
        if (id === null || chat.el.querySelector('aparte-chat-viewport')?.hasAttribute('loading')) return;
        const seen = JSON.stringify(chat.viewport.getMessages());
        for (const s of all) {
            if (s.conv === id && !seen.includes(`"${s.q}"`)) problems.push(`after "${trace.at(-1)}": ${s.q} is not on the screen of ${name(id)}`);
            else if (s.conv === id) for (const w of s.words) if (!seen.includes(w)) problems.push(`after "${trace.at(-1)}": ${w} is not on the screen of ${name(id)}`);
        }
    };
    await steps['send']!();
    for (let i = 0; i < STEPS; i++) {
        await steps[pick(bag)]!();
        await tick(pick([0, 1, 3]));
        await match();
        screen();
    }
    trace.push('— the end —');
    held = null; free();
    await tick(30);
    await match();
    // The page closes as it is.
    const strip = (): string => `${chat.composer().value} ${JSON.stringify(chat.composer().queued ?? [])}`;
    trace.push(`at rest: field ${JSON.stringify(chat.composer().value)}, strip ${JSON.stringify((chat.composer().queued ?? []).map((m: any) => m.content))}, requests ${JSON.stringify(p.replies.map((r) => r.request.messages.at(-1)?.content))}`);
    const holds = (text: string, q: string): boolean => new RegExp(`(\\\\n|\\b)${q}\\b`).test(text);
    // Back in the field, it may have been carried on to another conversation, and sent there with what was typed after it.
    const here = strip();
    for (const w of [...waits]) {
        if (!w.conv || !known().includes(w.conv) || holds(here, w.q)) continue;
        await chat.c.setConversationId(w.conv);
        await tick(5);
        if (holds(strip(), w.q)) continue;
        await match();
        if (waits.includes(w) && !holds(JSON.stringify([...disk.values()]), w.q)) problems.push(`${w.q}, which waited in ${name(w.conv)}, is nowhere`);
    }
    chat.off();
    await tick(30);
    // Every write made has landed: a slow machine has some left.
    for (let i = 0; i < 300 && (p.manager as any)._writing.size > 0; i++) await tick(2);
    await tick(5);
    const kept = new Map([...disk.entries()].map(([id, c]) => [id, structuredClone(c)] as const));
    for (const s of all) for (const w of [s.q, ...s.words]) if (s.conv !== null && !JSON.stringify(kept.get(s.conv) ?? '').includes(w)) problems.push(`${w} of ${name(s.conv)} is not on the disk`);
    for (const [id, a] of asks) {
        if (a.dead || yes.has(id)) continue;
        const call = JSON.stringify(kept.get(a.conv) ?? '').includes(`"${id}"`) ? (kept.get(a.conv).tree?.messages.map((x: any) => x.message) ?? kept.get(a.conv).messages).flatMap((m: any) => m.segments ?? []).find((s: any) => s.toolCall?.id === id) : undefined;
        if (call?.status !== 'awaiting-approval') problems.push(`the question ${id} of ${name(a.conv)} will not be asked again: ${call?.status}/${call?.abortCause}/${call?.approved}`);
    }
    for (const [id, times] of ran) if (times > 1) problems.push(`the tool of ${id} ran ${times} times`);
    for (const id of ran.keys()) if (!yes.has(id)) problems.push(`the tool of ${id} ran without a yes`);
    if (problems.length) for (const id of kept.keys()) trace.push(`disk ${name(id)}: ${JSON.stringify(p.saved(id))}`);
    closePages();
    return { trace, problems };
}

it('nothing said is lost, nothing is asked or done twice', async () => {
    const bad: string[] = [];
    for (const seed of SEEDS) {
        const { trace, problems } = await run(seed);
        if (problems.length > 0) bad.push(`seed ${seed}\n  ${[...new Set(problems)].slice(0, 4).join('\n  ')}\n    ${trace.join('\n    ')}`);
    }
    expect(bad.sort((a, b) => a.length - b.length).slice(0, 6).join('\n\n')).toBe('');
}, 20_000 + SEEDS.length * 5_000);
