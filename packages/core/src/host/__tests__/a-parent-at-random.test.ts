// @vitest-environment jsdom
/**
 * A parent that holds the list and the props of its chat, at random: it hands back the very list it is told, or one it builds at each
 * render, or none; it renders again when it likes, and when the field changes; it changes the conversation, the workspace, the session
 * in one render, in the order each framework hands its props over. The person sends, asks again, edits, opens, leaves, on a store that
 * is slow at times. What was said is on the screen of its conversation and of no other, on the disk, and in the list of the parent.
 *
 * To look further: APARTE_SEEDS=100 APARTE_FROM=1000 pnpm -C packages/core exec vitest run a-parent-at-random
 * PARENT=state|rows|late|none keeps one kind of parent, WITHOUT=session,edit leaves gestures out.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle, words } from '../../conversations/__tests__/saved-pages.js';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteChatRequest } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';

/** Those that found something once. `APARTE_SEEDS=200` looks further, from `APARTE_FROM`. */
const SEEDS = process.env['APARTE_SEEDS'] ? Array.from({ length: Number(process.env['APARTE_SEEDS']) }, (_, i) => Number(process.env['APARTE_FROM'] ?? 1) + i) : [1, 6, 10, 13, 14, 25, 26, 28, 32];
const N = SEEDS.length, STEPS = Number(process.env['STEPS'] ?? 16);
const ONLY = process.env['PARENT'], NOT = (process.env['WITHOUT'] ?? '').split(',').filter(Boolean);
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); });
const undo: (() => void)[] = [];
const closeAll = (): void => { for (const u of undo.splice(0).reverse()) { try { u(); } catch { /* */ } } document.body.replaceChildren(); };
afterEach(() => { closeAll(); vi.restoreAllMocks(); });
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const text = (m: AparteMessage): string => (m.role === 'user' ? m.content ?? '' : words(m) || (m.content ?? ''));
const tagsIn = (s: string): string[] => [...new Set(s.match(/\b(?:q|n|s_)[a-z0-9]*\d+(?:_\d+)?\b|\bx[a-z0-9]+_\d+\b/g) ?? [])];

async function space(prefix: string, tree: boolean, split: boolean, ids: string[]) {
    const disk = new Disk();
    for (const id of ids) {
        const messages = [
            { id: `${id}-q`, role: 'user', content: `s_${id}1`, timestamp: 1 },
            { id: `${id}-a`, role: 'assistant', content: '', segments: [{ id: `${id}-a-s`, type: 'text', content: `s_${id}2` }], status: 'completed', timestamp: 2 },
        ] as AparteMessage[];
        disk.rows.set(id, JSON.stringify({ id, title: id, createdAt: 1, updatedAt: 1, messages, ...(tree ? { tree: { headId: `${id}-a`, messages: [{ message: messages[0], parentId: null }, { message: messages[1], parentId: `${id}-q` }] } } : {}) }));
    }
    const requests: AparteChatRequest[] = [], replies: Reply[] = [];
    const config = configFor(requests, replies);
    const adapter = disk.adapter() as any;
    if (!split) { delete adapter.loadMeta; delete adapter.loadFull; }
    let held: Promise<void> | null = null, free: () => void = () => {};
    for (const k of ['save', 'update', 'loadFull']) if (adapter[k]) { const run = adapter[k]; adapter[k] = async (...a: unknown[]) => { if (held) await held; return run(...a); }; }
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    config.setConversationManager(manager);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    return { prefix, disk, config, manager, requests, replies, ids, hold: () => { held ??= new Promise((r) => { free = r; }); }, release: () => { held = null; free(); }, isHeld: () => held !== null };
}
type Space = Awaited<ReturnType<typeof space>>;
let chats = 0;

type Parent = 'state' | 'rows' | 'late' | 'none';
async function run(seed: number, kind?: Parent): Promise<{ trace: string[]; problems: string[] }> {
    const rand = rng(seed), pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
    const trace: string[] = [], problems: string[] = [];
    const parent = (kind ?? ONLY ?? pick(['state', 'rows', 'none'])) as Parent;
    const tree = rand() < 0.6, split = rand() < 0.5, follow = rand() < 0.5;
    const X = await space('X', tree, split, ['c1', 'c2']), Y = await space('Y', tree, split, ['d1', 'd2']);
    const order = pick([['config', 'session', 'id', 'messages'], ['id', 'messages', 'session', 'config'], ['config', 'id', 'messages', 'session']]);
    trace.push(`order ${order.join(' ')}`, `parent ${parent}, tree ${tree}, split ${split}, follows the selections ${follow}`);

    const followsField = rand() < 0.6; trace.push('follows the field: ' + followsField);
    // The parent's state.
    const P = { config: X, id: pick(['c1', null]) as string | null, session: null as null | { name: string; s: ReturnType<typeof createChatSession>; space: Space }, held: [] as AparteMessage[] };
    const root = document.createElement('div'); document.body.append(root); undo.push(() => root.remove());
    interface Wrapper { el: HTMLElement; host: AparteChatHost; composer: any; viewport: any; list: AparteMessage[]; props: { config: unknown; id: string | null; session: unknown; messages: AparteMessage[] }; bound: (() => void) | null }
    let w: Wrapper;
    const props = () => ({ config: P.config.config, id: P.id, session: P.session?.s, messages: parent === 'rows' ? P.held.map((m) => ({ ...m })) : P.held });
    let queued = false;
    const schedule = (): void => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; render(); }); };
    const sync = (me: Wrapper): void => { queueMicrotask(() => { if (me.bound) me.host.syncBubbles(); }); };
    const mount = (): void => {
        const el = document.createElement('div'); el.id = `r${++chats}`; el.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as any; (el as any).viewport = viewport; viewport.setAttribute('framework-managed', '');
        const composer = document.createElement('aparte-composer') as any; composer.setAttribute('target', el.id);
        el.append(viewport, composer); root.append(el);
        const p = props();
        const me = { el, viewport, composer, list: p.messages, props: p, bound: null } as unknown as Wrapper;
        w = me;
        me.host = new AparteChatHost({
            hostId: el.id, host: el, viewport, getMessages: () => me.list, setMessages: (l: AparteMessage[]) => { me.list = l; sync(me); },
            onMessagesChange: (l: AparteMessage[]) => {
                if (parent === 'none') return;
                if (parent === 'late') { const copy = structuredClone(l); setTimeout(() => { P.held = copy; schedule(); }, 6); return; }
                P.held = l; schedule();
            },
            afterRender: (cb: () => void) => { queueMicrotask(cb); }, resetComposer: () => composer.setValue(''), onLoadingChange: () => {},
        } as never, { config: p.config, session: p.session as never, conversationId: p.id, onConversationCreated: (id: string) => { P.id = id; trace.push(`  (created ${name(id)})`); schedule(); } });
        me.bound = me.host.bind();
        me.host.syncBubbles();
        // The page follows the field, as the guide of the composer does: it renders again at each change.
        if (followsField) el.addEventListener('aparte-composer-change', () => schedule());
    };
    const render = (): void => {
        if (!w?.bound) return;
        const next = props(), was = w.props; w.props = next;
        const hand: Record<string, () => void> = {
            config: () => { if (next.config !== was.config) w.host.setConfig(next.config); },
            session: () => { if (next.session !== was.session) w.host.setSession(next.session as never); },
            id: () => { if (next.id !== was.id) void w.host.syncConversationId(next.id); },
            messages: () => {
                if (next.messages === was.messages) return;
                const echo = w.host.takeEcho(next.messages);
                if (!echo && next.messages !== w.list) { w.list = next.messages; sync(w); if (next.messages.length === 0) w.host.clearRenderCache(); }
            },
        };
        for (const one of order) hand[one]!();
    };
    const names = new Map<string, string>();
    const name = (id: string | null): string => (id === null ? 'new' : /^([cd]\d|S\d+|new\d+)$/.test(id) ? id : names.get(id) ?? (names.set(id, `k${names.size + 1}`), names.get(id)!));
    /** Where what is said now belongs: a session, or a conversation, or a chat of its own. */
    let fresh = 0;
    const place = (): string => (P.session ? P.session.name : w.host.getConversationId() ?? `new${fresh}`);
    const said: { tag: string; place: string; space: Space; of?: string; off?: boolean }[] = [];
    interface Asked { q: string; place: string; reply: Reply; over: boolean; n: number; space: Space; label: string; gone?: boolean }
    const asked: Asked[] = [];
    let n = 0, typed: { t: string; place: string } | null = null;
    const dead = new Set<string>();
    const spaceOf = (): Space => P.session?.space ?? P.config;
    const loading = (): boolean => { const c = (w.host as any)._controller; return Boolean(c?._reading); };
    const steps: Record<string, () => Promise<void> | void> = {
        async send() {
            if (loading() || w.composer.getState().streaming) return;
            const q = `q${++n}`, s = spaceOf(), before = place();
            const counts = [X.replies.length, Y.replies.length];
            w.composer.setValue(q); typed = null; w.composer.submit();
            await settle(1);
            const here = P.session ? before : w.host.getConversationId() ?? before;
            // A new chat has a name now: what was said there goes with it.
            if (here !== before) for (const one of [...said, ...asked]) if (one.place === before) one.place = here;
            trace.push(`send ${q} in ${name(here.startsWith('new') || here.startsWith('S') ? here : here)}`);
            said.push({ tag: q, place: here, space: s, of: q });
            for (let i = 0; i < 20 && X.replies.length === counts[0] && Y.replies.length === counts[1]; i++) await settle(1);
            const reply = X.replies.length > counts[0]! ? X.replies.at(-1)! : Y.replies.length > counts[1]! ? Y.replies.at(-1)! : null;
            if (!reply) { trace.push('  (no request)'); return; }
            asked.push({ q, place: here, reply, over: false, n: 0, space: s, label: q });
        },
        async text() { const a = asked.filter((x) => !x.over && !x.reply.cut).at(-1); if (!a) return; const tag = `x${a.label}_${a.n++}`; trace.push(`text ${tag}`); a.reply.say(`${tag} `); await settle(1); if (!a.reply.cut) said.push({ tag, place: a.place, space: a.space, of: a.label, off: a.gone === true }); },
        async end() { const a = asked.filter((x) => !x.over && !x.reply.cut).at(-1); if (!a) return; a.over = true; trace.push(`end of ${a.q}`); a.reply.end(); await settle(3); },
        async retry() {
            if (P.session || loading() || w.composer.getState().streaming) return;
            const here = place(), path = w.host.getMessages(), r = path.at(-1);
            const a = asked.filter((x) => x.place === here && !x.gone).at(-1);
            if (!a || !r || r.role !== 'assistant' || path.at(-2)?.content !== a.q) return;
            const counts = [X.replies.length, Y.replies.length], label = `${a.q}v${++n}`;
            trace.push(`the reply to ${a.q} is asked again, as ${label}`);
            w.el.dispatchEvent(new CustomEvent('aparte-retry', { bubbles: true, composed: true, detail: { messageId: r.id, targetId: w.el.id } }));
            for (let i = 0; i < 20 && X.replies.length === counts[0] && Y.replies.length === counts[1]; i++) await settle(1);
            const reply = X.replies.length > counts[0]! ? X.replies.at(-1)! : Y.replies.length > counts[1]! ? Y.replies.at(-1)! : null;
            if (!reply) { trace.push('  (no request)'); return; }
            a.gone = true; for (const one of said) if (one.of === a.label && one.tag !== a.q) one.off = true;
            asked.push({ q: a.q, place: here, reply, over: false, n: 0, space: a.space, label });
        },
        async edit() {
            if (P.session || loading() || w.composer.getState().streaming) return;
            const here = place(), path = w.host.getMessages(), u = path.at(-2), a = asked.filter((x) => x.place === here && !x.gone).at(-1);
            if (!a || !u || u.role !== 'user' || u.content !== a.q) return;
            const q = `q${++n}`, counts = [X.replies.length, Y.replies.length];
            trace.push(`${a.q} is edited to ${q}`);
            w.el.dispatchEvent(new CustomEvent('aparte-edit', { bubbles: true, composed: true, detail: { messageId: u.id, content: q, targetId: w.el.id } }));
            for (let i = 0; i < 20 && X.replies.length === counts[0] && Y.replies.length === counts[1]; i++) await settle(1);
            const reply = X.replies.length > counts[0]! ? X.replies.at(-1)! : Y.replies.length > counts[1]! ? Y.replies.at(-1)! : null;
            if (!reply) { trace.push('  (no request)'); return; }
            for (const x of asked) if (x.place === here && x.q === a.q) { x.gone = true; for (const one of said) if (one.of === x.label) one.off = true; }
            for (const one of said) if (one.tag === a.q) one.off = true;
            said.push({ tag: q, place: here, space: a.space, of: q });
            asked.push({ q, place: here, reply, over: false, n: 0, space: a.space, label: q });
        },
        rerender() { trace.push('the parent renders again'); schedule(); },
        async pickIt() {
            if (P.session) return;
            const ids = P.config.manager.conversations.map((c) => c.id), id = pick([...ids, null]);
            trace.push(`click ${name(id)} in the list`);
            if (id === null && w.host.getConversationId() !== null) fresh++;
            window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id, targetId: w.el.id } }));
            if (follow) { P.id = id; schedule(); }
        },
        async prop() {
            const ids = P.config.manager.conversations.map((c) => c.id), id = pick([...ids, null]);
            if (id === P.id) return;
            trace.push(`the prop says ${name(id)}`);
            if (id === null && w.host.getConversationId() !== null) fresh++;
            P.id = id; schedule();
        },
        async space() {
            const to = P.config === X ? Y : X, ids = to.manager.conversations.map((c) => c.id), id = pick([...ids, null]);
            trace.push(`workspace ${to.prefix}, ${name(id)}`);
            if (id === null && w.host.getConversationId() !== null) fresh++;
            P.config = to; P.id = id; schedule();
        },
        async session() {
            if (P.session) { trace.push(`the session ${P.session.name} goes`); P.session = null; if (rand() < 0.5) { const ids = P.config.manager.conversations.map((c) => c.id); P.id = pick([...ids, null]); trace.push(`  with ${name(P.id)}`); } fresh++; schedule(); return; }
            const s = createChatSession({ config: P.config.config }); undo.push(() => s.dispose());
            P.session = { name: `S${++n}`, s, space: P.config };
            trace.push(`a session ${P.session.name}`); schedule();
        },
        hold() { trace.push('the store is slow'); X.hold(); Y.hold(); },
        release() { if (!X.isHeld()) return; trace.push('the store answers'); X.release(); Y.release(); },
        async hide() { if (P.session) return; trace.push(`hidden, and shown again on ${name(w.host.getConversationId())}`); const b = w.bound; w.bound = null; b?.(); await settle(pick([0, 4])); w.bound = w.host.bind(); w.host.syncBubbles(); schedule(); },
        async remount() { if (P.session) return; const id = w.host.getConversationId(); if (id === null && w.list.length) return; typed = null; trace.push(`drawn elsewhere, on ${name(id)}`); P.id = id; const b = w.bound; w.bound = null; w.el.remove(); b?.(); mount(); },
        notice() {
            if (parent === 'none' || loading()) return;
            const here = place(); if (here.startsWith('new') && P.held.length === 0) return;
            const tag = `n${++n}`; trace.push(`the app adds ${tag} in ${name(here)}`);
            P.held = [...P.held, { id: tag, role: 'assistant', content: tag, timestamp: 9 } as AparteMessage]; schedule(); said.push({ tag, place: here, space: spaceOf() });
        },
        config() { trace.push('a change of the config'); P.config.config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' }); },
        type() { if (w.composer.getState().streaming) return; const t = `t${++n}`; trace.push(`types ${t} in ${name(place())}`); w.composer.setValue(t); typed = { t, place: place() }; },
        async gone() {
            if (P.session) return;
            const ids = P.config.manager.conversations.filter((c) => !c.archivedAt).map((c) => c.id); if (!ids.length) return;
            const id = pick(ids), how = pick(['delete', 'archive'] as const);
            trace.push(`${name(id)} is ${how}d`);
            if (how === 'delete') { dead.add(id); }
            const open = w.host.getConversationId() === id;
            void P.config.manager[how](id);
            await settle(3);
            if (open && w.host.getConversationId() === null) { fresh++; if (typed?.place === id) typed.place = place(); }
        },
        async wait() { await settle(12); trace.push('…'); },
    };
    const weights: [string, number][] = [['send', 5], ['text', 6], ['end', 5], ['retry', 5], ['edit', 3], ['rerender', 3], ['pickIt', 5], ['prop', 4], ['space', 3], ['session', 4], ['hold', 1], ['release', 2], ['hide', 1], ['remount', 1], ['notice', 1], ['config', 1], ['wait', 3], ['type', 3], ['gone', 1]];
    // A notice added to the list of an app that writes late copies over it is the app's own to lose.
    const bag = weights.filter(([k]) => !NOT.includes(k) && !(parent === 'late' && k === 'notice')).flatMap(([k, x]) => Array<string>(x).fill(k));
    const check = (rest: boolean): void => {
        if (loading() || !w.bound) return;
        const here = place(), shown = w.host.getMessages(), seen = tagsIn(shown.map(text).join(' '));
        const last = trace.at(-1);
        for (const s of said) {
            if (dead.has(s.place)) continue;
            if (s.off) { if (s.place === here && seen.includes(s.tag)) problems.push(`after "${last}": ${s.tag}, of another version, is on the screen of ${name(here)}`); continue; }
            if (s.place === here && !seen.includes(s.tag)) problems.push(`after "${last}": ${s.tag} is not on the screen of ${name(here)}`);
            if (s.place !== here && seen.includes(s.tag)) problems.push(`after "${last}": ${s.tag} of ${name(s.place)} is on the screen of ${name(here)}`);
        }
        for (const t of seen.filter((x) => x.startsWith('s_'))) if (t.slice(2, -1) !== here) problems.push(`after "${last}": ${t} is on the screen of ${name(here)}`);
        const field = String(w.composer.value ?? '');
        if (typed && typed.place === here && field !== typed.t) problems.push(`after "${last}": ${typed.t}, typed in ${name(here)}, is not in the field any more: ${JSON.stringify(field)}`);
        if (typed && typed.place !== here && field === typed.t) problems.push(`after "${last}": ${typed.t}, typed in ${name(typed.place)}, is in the field of ${name(here)}`);
        if (typed && typed.place !== here) typed = null;
        if (rest && parent !== 'none') {
            const p = tagsIn(P.held.map(text).join(' ')), extra = p.filter((t) => !seen.includes(t)), less = seen.filter((t) => !p.includes(t));
            if (extra.length) problems.push(`after "${last}": the parent holds ${extra.join(' ')}, which ${name(here)} does not show`);
            if (less.length && !less.every((t) => t.startsWith('q'))) problems.push(`after "${last}": the parent was not told of ${less.join(' ')} in ${name(here)}`);
        }
    };
    mount();
    await settle(4);
    for (let i = 0; i < STEPS; i++) {
        await steps[pick(bag)]!();
        await settle(pick([0, 2, 4]));
        if (process.env['REST'] !== 'only') check(false);
        if (problems.length) break;
    }
    X.release(); Y.release();
    if (!problems.length) {
        trace.push('— the end —');
        await settle(30);
        check(true);
    }
    for (const s of [X, Y]) for (const r of s.requests) {
        const tags = tagsIn(JSON.stringify(r.messages)), q = [...r.messages].reverse().find((m) => m.role === 'user')?.content;
        const where = said.find((x) => x.tag === q)?.place;
        for (const t of tags) { const o = said.find((x) => x.tag === t)?.place ?? (t.startsWith('s_') ? t.slice(2, -1) : undefined); if (o !== undefined && where !== undefined && o !== where) problems.push(`the model reads ${t} of ${name(o)} for ${q} of ${name(where)}`); }
    }
    if (w!.bound) { const b = w!.bound; w!.bound = null; b(); }
    await settle(30);
    for (const s of said) {
        if (/^(new|S)/.test(s.place) || dead.has(s.place)) continue;
        const row = [X, Y].map((one) => one.disk.rows.get(s.place)).find(Boolean);
        if (!row || !tagsIn(row).includes(s.tag)) problems.push(`${s.tag} is not on the disk of ${name(s.place)}`);
    }
    for (const one of [X, Y]) for (const [id, row] of one.disk.rows) for (const t of tagsIn(JSON.stringify((JSON.parse(row) as any).messages))) {
        const o = t.startsWith('s_') ? t.slice(2, -1) : said.find((x) => x.tag === t)?.place;
        if (o !== undefined && o !== id && !/^(new|S)/.test(o)) problems.push(`the disk of ${name(id)} holds ${t} of ${name(o)}`);
    }
    for (const one of [X, Y]) for (const id of one.ids) if (!dead.has(id)) for (const k of [1, 2]) if (!one.disk.rows.get(id)!.includes(`s_${id}${k}`)) problems.push(`the disk of ${id} lost s_${id}${k}`);
    closeAll();
    return { trace, problems: [...new Set(problems)] };
}

it.each([['at random', undefined, SEEDS], ['at random, copies that come back late', 'late', process.env['APARTE_SEEDS'] ? SEEDS : [1, 3, 6, 9, 10, 11, 12, 19]]] as const)('%s', async (_what, kind, seeds) => {
    const bad: string[] = [];
    let count = 0;
    for (const seed of seeds) {
        const { trace, problems } = await run(seed, kind);
        if (problems.length) { count++; bad.push(`seed ${seed}\n  ${problems.slice(0, 5).join('\n  ')}\n    ${trace.join('\n    ')}`); }
    }
    expect(`${count} of ${seeds.length}\n${bad.sort((a, b) => a.length - b.length).slice(0, Number(process.env['SHOW'] ?? 6)).join('\n\n')}`).toBe(`0 of ${seeds.length}\n`);
}, 30_000 + N * 5_000);
