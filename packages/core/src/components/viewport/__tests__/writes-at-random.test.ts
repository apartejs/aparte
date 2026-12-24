// @vitest-environment jsdom
/**
 * Any series of ordinary writes leaves on screen what the chat holds: the thread as it was written, and the same one drawn from
 * nothing, say the same thing. A defect of two features together shows here before a person meets it.
 *
 * The seeds are always the same ones, so a red is found again: it prints its seed and the writes that lead to it. To look
 * further: `APARTE_SEEDS=300 APARTE_FROM=1000 pnpm -C packages/core exec vitest run writes-at-random`.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { storeOf } from '../../../session/chat-store.js';
import { giveStore } from '../../../session/show-store.js';
import type { AparteMessage } from '../../../types/models.js';
import { call, chat, differs, thought, words, type Chat } from './drawn-from-nothing.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A small seeded generator, so a failure is found again. */
const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

async function play(c: Chat, seed: number, steps: number, log: string[], reads: boolean): Promise<string[]> {
    const rnd = seeded(seed);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
    let store = storeOf(c.v)!;
    let n = 0;
    const id = (p: string): string => `${p}${++n}`;
    const wrap = (what: string, run: () => void): void => { log.push(what); run(); };
    /** What the reader opened, by row: where it is, and its element. */
    const held = new Map<string, { message: string; el: HTMLElement }>();
    const rowIn = (m: string, s: string): HTMLElement | null => c.v.querySelector<HTMLElement>(`aparte-chat-bubble[message-id="${m}"] [data-segment-id="${s}"]`);
    const disclosure = (el: HTMLElement | null): HTMLDetailsElement | null => (el?.matches('details') ? el as HTMLDetailsElement : el?.querySelector('details') ?? null);
    for (let i = 0; i < steps; i++) {
        store = storeOf(c.v)!;
        const path = store.getMessages();
        const last = path.at(-1);
        const reply = [...path].reverse().find((m) => m.role === 'assistant');
        const segs = reply?.segments ?? [];
        const seg = segs.length ? pick(segs) : undefined;
        const ops: [string, () => void][] = [
            ['user', () => { const m = id('u'); wrap(`append ${m}`, () => c.v.appendMessage({ id: m, role: 'user', content: `q ${m}`, timestamp: 1000 + n } as AparteMessage)); }],
            ['reply', () => { const m = id('r'); wrap(`append ${m} streaming`, () => c.v.appendMessage({ id: m, role: 'assistant', content: '', status: 'streaming', timestamp: 1000 + n } as AparteMessage)); }],
        ];
        if (reply) {
            const r = reply.id;
            ops.push(
                ['text', () => { const s = id('t'); wrap(`${r} add text ${s}`, () => c.v.addSegment(r, words(s, `**w** ${s} `) as never)); }],
                ['think', () => { const s = id('k'); wrap(`${r} add thinking ${s}`, () => c.v.addSegment(r, thought(s, `hm ${s} `, { isStreaming: true }) as never)); }],
                ['tool', () => { const s = id('c'); const st = pick(['pending', 'resolved', 'awaiting-approval', 'failed']); wrap(`${r} add call ${s} ${st}`, () => c.v.addSegment(r, call(s, st, {}, pick(['pay', 'throws', 'card', 'hidden'])) as never)); }],
                ['odd', () => { const s = id('x'); wrap(`${r} add odd ${s}`, () => c.v.addSegment(r, { id: s, type: 'martian', fallback: rnd() < 0.5 ? `odd ${s}` : undefined } as never)); }],
                ['complete', () => wrap(`${r} complete`, () => c.v.completeMessage(r))],
                ['status', () => { const st = pick(['completed', 'streaming', 'error', 'aborted']); wrap(`${r} status ${st}`, () => c.v.updateMessage(r, { status: st as never })); }],
                ['content undefined', () => { wrap(`${r} content undefined, segments new`, () => c.v.updateMessage(r, { content: undefined, segments: [words(id('t'), 'again') as never] })); }],
                ['segments undefined', () => { wrap(`${r} segments undefined, content new`, () => c.v.updateMessage(r, { content: `plain ${++n}`, segments: undefined })); }],
                ['code', () => { const s = id('d'); wrap(`${r} add code ${s}`, () => c.v.addSegment(r, { id: s, type: 'code', language: 'ts', content: `let ${s};` } as never)); }],
                ['activity', () => { const s = id('v'); const kind = pick(['plan', 'odd', 'bad']); wrap(`${r} add activity ${s} ${kind}`, () => c.v.addSegment(r, { id: s, type: 'activity', activityId: s, activityType: kind, content: { n } } as never)); }],
                ['error', () => { const s = id('e'); wrap(`${r} add error ${s}, status error`, () => { c.v.addSegment(r, { id: s, type: 'error', content: 'boom' } as never); c.v.updateMessage(r, { status: 'error' as never }); }); }],
                ['finish', () => { const f = pick(['length', 'stop', undefined]); wrap(`${r} finishReason ${f}`, () => c.v.updateMessage(r, { finishReason: f as never })); }],
                ['interrupted', () => { const f = pick(['page', undefined]); wrap(`${r} interrupted ${f}`, () => c.v.updateMessage(r, { interrupted: f as never })); }],
                ['author', () => { const a = pick([{ name: 'Marie', type: 'human' }, undefined]); wrap(`${r} author ${a?.name}`, () => c.v.updateMessage(r, { author: a as never })); }],
                ['summary', () => { const x = pick([{ summary: 'so far', count: 2, createdAt: 5 }, undefined]); wrap(`${r} contextSummary ${!!x}`, () => c.v.updateMessage(r, { contextSummary: x as never })); }],
                ['usage', () => { wrap(`${r} usage`, () => c.v.setUsage(r, { inputTokens: 1, outputTokens: 2 } as never)); }],
                ['segments again', () => { wrap(`${r} the same segments, handed again`, () => c.v.updateMessage(r, { segments: (store.getMessage(r)?.segments ?? []).map((x) => ({ ...x })) })); }],
                ['segments fewer', () => { wrap(`${r} its segments but the last`, () => c.v.updateMessage(r, { segments: (store.getMessage(r)?.segments ?? []).slice(0, -1) })); }],
                ['note', () => { const note = pick(['read', undefined]); wrap(`${r} note ${note}`, () => c.v.updateMessage(r, { note })); }],
                ['retry', () => { const m = id('r'); wrap(`retry ${r} -> ${m}`, () => { c.v.addSiblingOf(r, { id: m, role: 'assistant', content: '', status: 'pending', timestamp: 1000 + n } as AparteMessage); }); }],
                ['prev', () => wrap(`prev ${r}`, () => c.v.navigateBranch(r, 'prev'))],
                ['next', () => wrap(`next ${r}`, () => c.v.navigateBranch(r, 'next'))],
            );
            if (seg) {
                const s = seg.id;
                ops.push(
                    ['chunk', () => { if ('content' in seg && typeof (seg as { content?: unknown }).content === 'string') wrap(`${r}/${s} chunk`, () => c.v.appendToSegment(r, s, `more **b${++n}** `)); }],
                    ['chunk2', () => { if ('content' in seg && typeof (seg as { content?: unknown }).content === 'string') wrap(`${r}/${s} chunk`, () => c.v.appendToSegment(r, s, `and ${++n}. `)); }],
                    ['settle', () => wrap(`${r}/${s} settle`, () => c.v.updateSegment(r, s, { isStreaming: false }))],
                    ['remove', () => wrap(`${r}/${s} remove`, () => c.v.removeSegment(r, s))],
                    ['cite', () => { if (seg.type === 'text' && typeof (seg as { content?: unknown }).content === 'string') { const end = Math.max(1, ((seg as { content: string }).content).length - 1); const on = rnd() < 0.7; wrap(`${r}/${s} sources ${on}`, () => c.v.updateSegment(r, s, (on ? { sources: [{ id: 's1', url: 'https://a.example/x', title: 'A' }], citations: [{ end, sources: ['s1'] }] } : { sources: undefined, citations: undefined }) as never)); } }],
                    ['replace', () => { if ('content' in seg && typeof (seg as { content?: unknown }).content === 'string') wrap(`${r}/${s} other words`, () => c.v.updateSegment(r, s, { content: `other ${++n}` } as never)); }],
                );
                if (seg.type === 'tool_call') {
                    ops.push(
                        ['call status', () => { const st = pick(['pending', 'resolved', 'awaiting-approval', 'failed', 'aborted', 'rejected']); wrap(`${r}/${s} ${st}`, () => c.v.updateSegment(r, s, { status: st, result: st === 'resolved' ? `res ${++n}` : undefined } as never)); }],
                        ['call undefined', () => wrap(`${r}/${s} result undefined`, () => c.v.updateSegment(r, s, { result: undefined, queued: undefined, approved: undefined } as never))],
                    );
                }
            }
        }
        const q = [...path].reverse().find((m) => m.role === 'user');
        const two = c as Chat & { stores?: [ReturnType<typeof storeOf>, ReturnType<typeof storeOf>] };
        ops.push(
            ['advisor', () => { const m = id('h'); wrap(`append advisor ${m}`, () => c.v.appendMessage({ id: m, role: 'assistant', author: { name: 'Marie', type: 'human' }, content: `hello ${m}`, timestamp: 1000 + n } as AparteMessage)); }],
            ['notice', () => { const m = id('n'); wrap(`append notice ${m}`, () => c.v.appendMessage({ id: m, role: 'assistant', kind: 'notice', content: `joined ${m}`, timestamp: 1000 + n } as AparteMessage)); }],
            ['question and reply', () => { const u = id('u'), m = id('r'); wrap(`append ${u} and ${m} in one breath`, () => { c.v.appendMessage({ id: u, role: 'user', content: `q ${u}`, timestamp: 1000 + n } as AparteMessage); c.v.appendMessage({ id: m, role: 'assistant', content: '', status: 'pending', timestamp: 1000 + n } as AparteMessage); }); }],
            ['tree', () => wrap('export and import the tree', () => c.v.importTree(structuredClone(c.v.exportTree())))],
            ['list', () => wrap('set the messages again', () => c.v.setMessages(structuredClone(c.v.getMessages())))],
            ['clear', () => { if (rnd() < 0.3) wrap('clear all', () => c.v.clearAll()); }],
            ['another conversation', () => {
                two.stores ??= [store, new (store.constructor as new (config: () => unknown) => NonNullable<ReturnType<typeof storeOf>>)(() => c.config)];
                const other = two.stores[0] === storeOf(c.v) ? two.stores[1]! : two.stores[0]!;
                wrap(`the other conversation (${other.getMessages().length} messages)`, () => { giveStore(c.v, other); });
            }],
            ['out of sight', () => {
                if (!two.stores) return;
                const other = two.stores[0] === storeOf(c.v) ? two.stores[1]! : two.stores[0]!;
                const m = other.getMessages().at(-1);
                if (!m || m.role !== 'assistant') return;
                const s = id('t');
                wrap(`out of sight, ${m.id} goes on with ${s}`, () => { other.addSegment(m.id, words(s, `far ${s} `) as never); if (rnd() < 0.5) other.update(m.id, { status: 'completed' }); });
            }],
        );
        if (q) ops.push(
            ['answers', () => wrap(`remove the answers to ${q.id}`, () => c.v.truncateResponsesAfter(q.id))],
            ['files', () => { const f = rnd() < 0.7 ? [{ id: 'f', name: 'a.png', type: 'image/png', url: 'https://a.example/a.png' }] : undefined; wrap(`${q.id} attachments ${!!f}`, () => c.v.updateMessage(q.id, { attachments: f as never })); }],
            ['reworded', () => { const w = `reworded ${++n}`; wrap(`${q.id} content ${w}`, () => c.v.updateMessage(q.id, { content: w, tokens: undefined })); }],
        );
        if (reply && !reply.segments?.length) ops.push(
            ['token', () => { const w = `tok${++n} `; wrap(`${reply.id} token`, () => c.v.appendToken(reply.id, w)); }],
            ['token', () => { const w = `**tok${++n}** `; wrap(`${reply.id} token`, () => c.v.appendToken(reply.id, w)); }],
            ['step', () => { const w = rnd() < 0.6 ? `step ${++n}` : null; wrap(`${reply.id} step ${w}`, () => { if (reply.isStreaming) { c.v.setStep(reply.id, w); c.v.setStep(reply.id, null); } }); }],
        );
        if (last && path.length > 3 && store.getBranches(last.id).length === 1) ops.push(['truncate', () => wrap(`truncate ${last.id}`, () => c.v.truncateFrom(last.id))]);
        ops.push(
            ['move', () => wrap('move the chat', () => { const h = c.host; document.body.append(document.createElement('i')); document.body.append(h); })],
            ['locale', () => { const tag = pick(['fr', 'en']); wrap(`locale ${tag}`, () => c.config.setLocale({ tag, copy: `copy-${tag}`, turnUsed: `used {tools} ${tag}` } as never)); }],
            ['registry', () => { const on = rnd() < 0.5; wrap(`renderer of pay ${on}`, () => { if (on) c.config.registerToolRenderer('pay', { render: (x) => `<div class="pay">${x.status}</div>` }); else c.config.registerToolRenderer('pay', { render: () => '' }); }); }],
            ['markdown', () => { const m = ++n; wrap(`markdown provider ${m}`, () => c.config.setMarkdownProvider((raw) => `<p data-md="${m}">${raw}</p>`)); }],
            ['aside', () => { wrap('put aside and back', () => { const h = c.host; h.remove(); }); }],
        );
        if (reads) {
            const rows = [...c.v.querySelectorAll<HTMLElement>('aparte-chat-bubble [data-segment-id]')].filter((r) => disclosure(r) && !disclosure(r)!.open);
            if (rows.length) ops.push(['reader', () => {
                const r = pick(rows); const m = r.closest('aparte-chat-bubble')!.getAttribute('message-id')!; const s = r.getAttribute('data-segment-id')!;
                wrap(`the reader opens ${m}/${s}`, () => { const d = disclosure(r)!; d.querySelector('summary')!.click(); if (!d.open) d.open = true; });
                held.set(s, { message: m, el: r });
            }], ['reader', () => {}]);
        }
        const [name, run] = pick(ops);
        const pathBefore = store.getMessages().map((m) => m.id).join();
        run();
        if (reads) {
            const said = log.at(-1) ?? '';
            // Drawn again from the start: what the reader opened may close, and whatever is open is where it is.
            const whole = /segments|locale|renderer of|markdown|put aside|the tree|the messages again/.test(said) || store.getMessages().map((m) => m.id).join() !== pathBefore || /^(prev|next|retry)/.test(said);
            for (const [s, h] of [...held]) {
                const now = rowIn(h.message, s);
                if (whole || !now || said.includes(`/${s} `)) { if (!now || !disclosure(now)?.open) held.delete(s); else h.el = now; continue; }
                if (now !== h.el || !disclosure(now)?.open) return [`the reader had ${h.message}/${s} open: ${now === h.el ? 'closed' : 'another row in its place'}${now && disclosure(now)?.open ? ', open' : ''}`];
            }
        }
        if (name === 'aside') { await tick(); document.body.append(c.host); }
        if (rnd() < 0.5) await tick();
        const bad = await differs(c.v, c.config);
        if (bad.length) return bad;
    }
    return [];
}
const SEEDS = Number(process.env['APARTE_SEEDS'] ?? 4);
const FROM = Number(process.env['APARTE_FROM'] ?? 1);

const tunes: [string, (c: Chat['config']) => void][] = [
    ['plain', (c) => {
        c.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '', continueRequest: () => null } as never);
        c.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        c.setBubbleActions({ copy: true, retry: true, edit: true, feedback: true, info: true });
        c.registerActivityRenderer('plan', { render: (s: { content: unknown }) => `<div class="plan">${JSON.stringify(s.content)}</div>` } as never);
        c.registerActivityRenderer('bad', { render: () => { throw new Error('bad activity'); } } as never);
        c.registerToolDisplay('hidden', { hidden: true }); c.registerToolDisplay('pay', { details: true });
        c.registerToolRenderer('throws', { render: (s) => { if (s.status === 'resolved') throw new Error('no longer reads it'); return `<div class="mine">${s.status}</div>`; } });
        c.registerToolRenderer('card', { render: (s) => { if (s.status === 'failed') throw new Error('cannot'); return `<div class="card">${s.status}</div>`; }, update: (el, s) => { if (s.status === 'failed') throw new Error('cannot'); el.textContent = String(s.status); } });
    }],
];
tunes.push(['folds', (c) => { tunes[0]![1](c); c.setTurnSummary(true as never); }]);

for (const [what, tune] of tunes) for (const reads of [false, true]) {
    it(`${what}${reads ? ', and a reader who opens rows' : ''}`, async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const seen = new Map<string, string>();
        for (let seed = FROM; seed < FROM + SEEDS; seed++) {
            document.body.innerHTML = '';
            const c = chat([], tune);
            const log: string[] = [];
            const bad = await play(c, seed, 40, log, reads);
            if (bad.length === 0) continue;
            const key = bad[0]!.replace(/\d+/g, '#').replace(/^[^:]*?\./, '').slice(0, 260);
            if (!seen.has(key)) seen.set(key, `seed ${seed}\n   ${log.join('\n   ')}\n   => ${bad.join('\n   => ')}`);
        }
        expect([...seen.values()].join('\n\n')).toBe('');
    }, 20_000 + SEEDS * 2_000);
}
