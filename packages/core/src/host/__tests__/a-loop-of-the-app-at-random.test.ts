// @vitest-environment jsdom
/**
 * An app with a loop of its own, at random: it writes through the methods of the chat, and in the list it holds, which it hands back
 * as it is or builds at each render. What it wrote last is what is shown.
 *
 * To look further: APARTE_SEEDS=120 APARTE_FROM=1000 pnpm -C packages/core exec vitest run a-loop-of-the-app-at-random
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import type { AparteMessage } from '../../types/models.js';

/** Those that found something once, and a few more. `APARTE_SEEDS=200` looks further, from `APARTE_FROM`. */
const SEEDS = process.env['APARTE_SEEDS'] ? Array.from({ length: Number(process.env['APARTE_SEEDS']) }, (_, i) => Number(process.env['APARTE_FROM'] ?? 1) + i) : [13, 17, 31, 1, 2, 3];
const N = SEEDS.length, STEPS = Number(process.env['STEPS'] ?? 12);
const NOT = (process.env['WITHOUT'] ?? '').split(',').filter(Boolean);
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
type Seg = { id: string; type: string; content?: string; status?: string; result?: unknown };
interface Msg { id: string; role: string; content: string; status?: string; segments: Seg[] }
const brief = (m: any): string => `${m.id}${m.status && m.role === 'assistant' ? `[${m.status}]` : ''}:${m.content ?? ''}${(m.segments ?? []).map((s: any) => `{${s.id} ${s.type === 'tool_call' ? s.status : s.content}}`).join('')}`;
let chats = 0;
async function run(seed: number): Promise<{ trace: string[]; problems: string[] }> {
    const rand = rng(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const trace: string[] = [], problems: string[] = [];
    const rows = rand() < 0.4;
    trace.push(rows ? 'a parent that builds its list at each render' : 'a parent that holds the list');
    const el = document.createElement('div'); el.id = `o${++chats}`; el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as any; (el as any).viewport = viewport; viewport.setAttribute('framework-managed', '');
    el.append(viewport); document.body.append(el);
    const w = { list: [] as AparteMessage[], held: [] as AparteMessage[], given: [] as AparteMessage[], queued: false };
    const render = (): void => {
        const next = rows ? w.held.map((m) => ({ ...m })) : w.held;
        if (next === w.given) return;
        w.given = next;
        if (host.takeEcho(next) || next === w.list) return;
        w.list = next; queueMicrotask(() => host.syncBubbles()); if (!next.length) host.clearRenderCache();
    };
    const schedule = (): void => { if (w.queued) return; w.queued = true; queueMicrotask(() => { w.queued = false; render(); }); };
    const host: AparteChatHost = new AparteChatHost({
        hostId: el.id, host: el, viewport, getMessages: () => w.list, setMessages: (l: AparteMessage[]) => { w.list = l; queueMicrotask(() => host.syncBubbles()); },
        onMessagesChange: (l: AparteMessage[]) => { w.held = l; schedule(); }, onMessageAppended: () => {}, afterRender: (cb: () => void) => queueMicrotask(cb), resetComposer: () => {},
    } as never, { config: new AparteConfig() });
    const off = host.bind();
    const truth: Msg[] = [];
    let n = 0;
    const lastReply = (): Msg | undefined => truth.filter((m) => m.role === 'assistant').at(-1);
    const writing = (): Msg | undefined => { const r = lastReply(); return r && r.status === 'streaming' && truth.at(-1) === r ? r : undefined; };
    /** The app writes in the list it holds, as `setMessages((l) => …)` does. */
    const inList = (f: (l: AparteMessage[]) => AparteMessage[]): void => { w.held = f(w.held); schedule(); };
    const mapMsg = (id: string, f: (m: any) => any) => (l: AparteMessage[]): AparteMessage[] => l.map((m) => (m.id === id ? f(m) : m));
    const has = (id: string): boolean => w.held.some((m) => m.id === id);
    const steps: Record<string, () => Promise<void> | void> = {
        ask() {
            if (writing()) return;
            const u = `u${++n}`, r = `r${++n}`;
            trace.push(`chat: a question ${u}, and the reply ${r} begins`);
            host.appendMessage({ id: u, role: 'user', content: u, timestamp: n } as AparteMessage);
            host.appendMessage({ id: r, role: 'assistant', content: '', timestamp: n, status: 'streaming' } as AparteMessage);
            truth.push({ id: u, role: 'user', content: u, segments: [] }, { id: r, role: 'assistant', content: '', status: 'streaming', segments: [] });
        },
        text() {
            const r = writing(); if (!r) return;
            const last = r.segments.at(-1), word = `w${++n} `;
            if (last?.type === 'text') { trace.push(`chat: ${word}in ${last.id}`); host.appendToSegment(last.id, word); last.content += word; }
            else { const id = `s${++n}`; trace.push(`chat: a text ${id} with ${word}`); host.addSegment({ id, type: 'text', content: word } as never); r.segments.push({ id, type: 'text', content: word }); }
        },
        call() { const r = writing(); if (!r) return; const id = `k${++n}`; trace.push(`chat: a call ${id}`); host.addSegment({ id, type: 'tool_call', status: 'pending', toolCall: { id, name: 'look', input: {} } } as never); r.segments.push({ id, type: 'tool_call', status: 'pending' }); },
        callEnds() { const r = lastReply(), k = r?.segments.find((s) => s.type === 'tool_call' && (s.status === 'pending' || s.status === 'awaiting-approval')); if (!r || !k || truth.at(-1) !== r) return; const status = pick(['resolved', 'awaiting-approval', 'failed']); if (status === k.status) return; trace.push(`chat: ${k.id} is ${status}`); host.updateSegment(k.id, { status } as never); k.status = status; },
        ends() { const r = writing(); if (!r) return; trace.push(`chat: ${r.id} is over`); host.updateMessage(r.id, { status: 'completed' }); r.status = 'completed'; for (const s of r.segments) void s; },
        listCall() { const r = lastReply(), k = r?.segments.find((s) => s.type === 'tool_call' && (s.status === 'pending' || s.status === 'awaiting-approval')); if (!r || !k || !has(r.id)) return; const status = pick(['resolved', 'awaiting-approval', 'failed']); if (status === k.status) return; trace.push(`list: ${k.id} is ${status}`); inList(mapMsg(r.id, (m) => ({ ...m, segments: m.segments.map((s: any) => (s.id === k.id ? { ...s, status } : s)) }))); k.status = status; },
        listEnds() { const r = writing(); if (!r || !has(r.id)) return; const status = pick(['completed', 'failed']); trace.push(`list: ${r.id} is ${status}`); inList(mapMsg(r.id, (m) => ({ ...m, status }))); r.status = status; },
        listText() { const r = lastReply(); if (!r || r.status === 'streaming' || !has(r.id)) return; const t = r.segments.find((s) => s.type === 'text'); if (!t) return; const word = `edited${++n}`; trace.push(`list: ${t.id} reads ${word}`); inList(mapMsg(r.id, (m) => ({ ...m, segments: m.segments.map((s: any) => (s.id === t.id ? { ...s, content: word } : s)) }))); t.content = word; },
        listAdds() { const r = lastReply(); if (!r || !has(r.id)) return; const id = `a${++n}`; trace.push(`list: a text ${id} at the end of ${r.id}`); inList(mapMsg(r.id, (m) => ({ ...m, segments: [...(m.segments ?? []), { id, type: 'text', content: id }] }))); r.segments.push({ id, type: 'text', content: id }); },
        listNotice() { if (writing() || truth.some((m) => !has(m.id))) return; const id = `n${++n}`; trace.push(`list: a notice ${id}`); inList((l) => [...l, { id, role: 'assistant', content: id, timestamp: n } as AparteMessage]); truth.push({ id, role: 'assistant', content: id, segments: [] }); },
        listRemoves() { if (writing() || truth.length < 2 || truth.some((m) => !has(m.id))) return; const gone = truth.at(-1)!; trace.push(`list: ${gone.id} goes`); inList((l) => l.filter((m) => m.id !== gone.id)); truth.pop(); },
        listNote() { const r = lastReply(); if (!r || !has(r.id)) return; trace.push(`list: a note on ${r.id}`); inList(mapMsg(r.id, (m) => ({ ...m, metadata: { note: ++n } }))); },
        async frame() { trace.push('…'); await settle(20); },
    };
    const weights: [string, number][] = [['ask', 4], ['text', 6], ['call', 4], ['callEnds', 3], ['ends', 3], ['listCall', 4], ['listEnds', 2], ['listText', 2], ['listAdds', 1], ['listNotice', 1], ['listRemoves', 1], ['listNote', 1], ['frame', 6]];
    const bag = weights.filter(([k]) => !NOT.includes(k)).flatMap(([k, x]) => Array<string>(x).fill(k));
    for (let i = 0; i < STEPS && !problems.length; i++) {
        await steps[pick(bag)]!();
        // A gesture of the app in its list comes after what it was told: a frame at least.
        await settle(20);
        const shown = host.getMessages().map(brief), want = truth.map(brief);
        if (JSON.stringify(shown) !== JSON.stringify(want)) problems.push(`after "${trace.at(-1)}"\n      shown ${shown.join('  ')}\n      wrote ${want.join('  ')}`);
    }
    off(); el.remove();
    return { trace, problems };
}
it('at random', async () => {
    const bad: { seed: number; text: string; last: string }[] = [];
    for (const seed of SEEDS) { const { trace, problems } = await run(seed); if (problems.length) bad.push({ seed, last: trace.at(-1)!.replace(/[a-z]\d+/g, '_'), text: `seed ${seed}\n  ${problems.join('\n  ')}\n    ${trace.join('\n    ')}` }); }
    const kinds = new Map<string, number>(); for (const b of bad) kinds.set(b.last, (kinds.get(b.last) ?? 0) + 1);
    const seen = new Set<string>(), shown = bad.sort((a, b) => a.text.length - b.text.length).filter((b) => !seen.has(b.last) && seen.add(b.last)).slice(0, Number(process.env['SHOW'] ?? 8));
    expect(`${bad.length} of ${N} ${JSON.stringify([...kinds])}\n${shown.map((b) => b.text).join('\n\n')}`).toBe(`0 of ${N} []\n`);
}, 30_000 + N * 5_000);
