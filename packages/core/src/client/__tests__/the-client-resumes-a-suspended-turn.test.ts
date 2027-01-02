// @vitest-environment jsdom
/**
 * The client drives a paused server run: now, or after a reload.
 *
 * A server loop suspends on calls only the page can answer. The runner is a pipe and
 * sees no message, so the CLIENT asks — through the same approval channel a run in the
 * page uses, or by running the browser tool — and runs again with the answers, into the
 * same bubble, under one pair of lifecycle events. A conversation reloaded with a paused
 * call resumes through the same path (`resumeDeferred`).
 */
import { describe, it, expect, vi } from 'vitest';
import { runStreamAgent } from '@aparte/engine';
import { AparteClient } from '../aparte-client.js';
import { AparteConfig } from '../../config/index.js';
import { attachConfig } from '../../config/config-context.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';
import type { AparteStreamRunOptions } from '../stream-adapter.js';

/** A chat target that keeps what it is told, the way a viewport does. */
function chat(initial: AparteMessage[] = []) {
    const messages: AparteMessage[] = structuredClone(initial);
    const events: string[] = [];
    const el = document.createElement('div');
    const last = () => messages[messages.length - 1]!;
    Object.assign(el, {
        appendMessage: (m: AparteMessage) => { messages.push({ ...m }); },
        updateMessage: (id: string, u: Partial<AparteMessage>) => {
            const m = messages.find((x) => x.id === id);
            if (m) Object.assign(m, u);
        },
        addSegment: (s: AparteSegment) => { const m = last(); m.segments = [...(m.segments ?? []), s]; },
        // The viewport's one-argument form: the CURRENT message, which a retry moves.
        updateSegment: (id: string, u: Partial<AparteSegment>) => {
            const m = last();
            if (m.segments) m.segments = m.segments.map((s) => (s.id === id ? { ...s, ...u } as AparteSegment : s));
        },
        updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {},
        getMessages: () => messages,
    });
    for (const type of ['aparte-message-start', 'aparte-message-paused', 'aparte-message-resumed', 'aparte-message-done', 'aparte-message-aborted', 'aparte-message-error']) {
        el.addEventListener(type, () => events.push(type));
    }
    document.body.appendChild(el);
    return { el, messages, events };
}

type Script = (opts: AparteStreamRunOptions, call: number) => void | Promise<void>;

/** A runner that plays one script per call, and records what each call was given. */
function runner(...scripts: Script[]) {
    const calls: AparteStreamRunOptions[] = [];
    const run = async (opts: AparteStreamRunOptions) => {
        calls.push(structuredClone({ ...opts, emitter: undefined, transportCall: undefined, toolLookup: undefined, toolConfigLookup: undefined, approvalResolver: undefined, onToolError: undefined, idGen: undefined, signal: undefined }) as never);
        await scripts[calls.length - 1]?.(opts, calls.length - 1);
        return undefined;
    };
    return { run, calls };
}

const pauseOn = (...pending: { id: string; name: string; reason: 'approval' | 'external' }[]): Script => (opts) => {
    opts.emitter({ type: 'run-start' });
    for (const p of pending) {
        opts.emitter({ type: 'tool-start', toolCallId: p.id, name: p.name, input: { path: p.id } });
        if (p.reason === 'approval') opts.emitter({ type: 'tool-awaiting-approval', toolCallId: p.id, name: p.name, input: { path: p.id } });
    }
    opts.emitter({
        type: 'run-suspended',
        pending: pending.map((p) => ({ toolCallId: p.id, name: p.name, input: { path: p.id }, reason: p.reason })),
        ticket: 'T',
    } as never);
};

const finish: Script = (opts) => {
    opts.emitter({ type: 'run-start' });
    opts.emitter({ type: 'turn-start' });
    opts.emitter({ type: 'text-delta', delta: 'Done.' });
    opts.emitter({ type: 'text-flush' });
    opts.emitter({ type: 'run-done' });
};

/** What a server replays when it resumes an approved call, before the rest of the turn. */
const resumeApproved = (id: string): Script => (opts, call) => {
    opts.emitter({ type: 'run-start' });
    opts.emitter({ type: 'tool-approved', toolCallId: id });
    opts.emitter({ type: 'tool-resolved', toolCallId: id, result: 'deleted' });
    opts.emitter({ type: 'turn-start' });
    opts.emitter({ type: 'text-delta', delta: 'Done.' });
    opts.emitter({ type: 'text-flush' });
    opts.emitter({ type: 'run-done' });
    void call;
};

/** The chat each client of this file answers. */
const chatOf = new WeakMap<AparteClient, HTMLElement>();

function client(el: HTMLElement, streamRunner: ReturnType<typeof runner>['run'], extra: Record<string, unknown> = {}) {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    const c = new AparteClient({ config: cfg, autoRegister: false, targetResolver: () => el as never, streamRunner, ...extra } as never);
    chatOf.set(c, el);
    return { c, cfg };
}

/** A saved conversation whose last reply paused on c1, as a reload finds it. */
const pausedTranscript = (): AparteMessage[] => [
    { id: 'u1', role: 'user', content: 'delete a', timestamp: 1 },
    { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [
        { id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' } } as AparteSegment,
    ] },
];

const rowOf = (messages: AparteMessage[], id: string) =>
    messages.flatMap((m) => m.segments ?? []).find((s) => s.id === `tool-${id}`) as { status: string; deferred?: unknown };

/** Starts the client, dispatches an event on its chat, and waits for the turn it starts to end. */
async function turnOf(c: AparteClient, type: string, detail: Record<string, unknown>): Promise<void> {
    const el = chatOf.get(c)!;
    const listening = new AbortController();
    const ended = new Promise<void>((resolve) => {
        for (const end of ['done', 'error', 'aborted']) {
            el.addEventListener(`aparte-message-${end}`, () => resolve(), { signal: listening.signal });
        }
    });
    c.start();
    try {
        el.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: detail }));
        await ended;
        // What the turn does on its way out, after it said it ended. Microtasks: a timer may be faked.
        for (let tick = 0; tick < 10; tick++) await null;
    } finally {
        listening.abort();
        c.stop();
    }
}

const send = (c: AparteClient, content = 'delete a') => turnOf(c, 'aparte-send', { content });

/** An event the client refuses starts no turn, so there is no end to wait for: a few macrotasks. */
async function refused(c: AparteClient, type: string, detail: Record<string, unknown>): Promise<void> {
    c.start();
    chatOf.get(c)!.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
    for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => { setTimeout(resolve, 0); });
    c.stop();
}

/** Approves what the chat's panel is asked, and records the call: `pauseOn` puts its id in the arguments shown. */
function answersThePanel(el: HTMLElement, cfg: AparteConfig, asked: string[], yes: (id: string) => boolean = () => true): void {
    attachConfig(el, cfg);
    cfg.setElicitationPresenter(async (request) => {
        const id = /[a-z]\d/.exec(String(request.details))![0];
        asked.push(id);
        return yes(id) ? { action: 'accept', content: { option: 'allow' } } : { action: 'decline' };
    });
}

describe('the client resumes a paused server run', () => {
    it('asks through the approval channel, then runs again with the answer, into the same bubble', async () => {
        const { el, messages } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const asked: string[] = [];
        const { c } = client(el, r.run, { approvalResolver: async (call: { id: string }) => { asked.push(call.id); return { approved: true }; } });
        await send(c);

        expect(asked).toEqual(['c1']);
        expect(r.calls).toHaveLength(2);
        expect(r.calls[1]!.messageId).toBe(r.calls[0]!.messageId);
        expect(r.calls[1]!.deferral).toEqual({ outcomes: { c1: { kind: 'decision', approved: true } }, token: 'T' });
        // The resume's history ends on the envelope, the paused call left open.
        const tail = r.calls[1]!.baseRequest.messages.at(-1)!;
        expect(tail).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1', name: 'delete_file' }] });
        const reply = messages.find((m) => m.id === r.calls[0]!.messageId)!;
        expect(reply.segments?.some((s) => s.type === 'text' && (s as { content: string }).content === 'Done.')).toBe(true);
    });

    it('puts a call the SERVER gated to the person, even for a tool the page does not know', async () => {
        // The page's default channel falls back to the tool's own `needsApproval` — and a
        // server tool is unknown here, so that fallback said "allow" and the page approved,
        // silently, a call the server wanted a person to decide. The server gated it: with
        // no opinion from the page's policy, the person is asked.
        const { el } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c, cfg } = client(el, r.run);
        const asked: string[] = [];
        answersThePanel(el, cfg, asked);
        await send(c);
        expect(asked).toEqual(['c1']);

        // A policy that HAS an opinion still answers alone (plugin-approval's `auto` mode).
        cfg.setApprovalPolicy(() => ({ verdict: 'allow' }));
        const r2 = runner(pauseOn({ id: 'c2', name: 'delete_file', reason: 'approval' }), finish);
        const { el: el2 } = chat();
        const { c: c2, cfg: cfg2 } = client(el2, r2.run);
        cfg2.setApprovalPolicy(() => ({ verdict: 'allow' }));
        const asked2: string[] = [];
        answersThePanel(el2, cfg2, asked2);
        await send(c2);
        expect(asked2).toEqual([]);
        expect(r2.calls[1]!.deferral!.outcomes).toEqual({ c2: { kind: 'decision', approved: true } });
    });

    it('answers two approvals of one reply in ONE resume', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'd1', name: 'delete_file', reason: 'approval' }, { id: 'd2', name: 'delete_file', reason: 'approval' }), finish);
        const asked: string[] = [];
        const { c } = client(el, r.run, { approvalResolver: async (call: { id: string }) => { asked.push(call.id); return { approved: call.id === 'd1' }; } });
        await send(c);

        expect(asked).toEqual(['d1', 'd2']);
        expect(r.calls).toHaveLength(2);
        expect(r.calls[1]!.deferral!.outcomes).toEqual({
            d1: { kind: 'decision', approved: true },
            d2: { kind: 'decision', approved: false },
        });
    });

    it('forgets the pause once the call is answered: no ticket stays in the saved row', async () => {
        const { el, messages } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), resumeApproved('c1'));
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        await send(c);
        const row = messages.flatMap((m) => m.segments ?? []).find((s) => s.id === 'tool-c1') as { status: string; deferred?: unknown };
        expect(row.status).toBe('resolved');
        expect(row.deferred).toBeUndefined();
    });

    it('runs a browser tool in the page and sends its result', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'q1', name: 'ask_user', reason: 'external' }), finish);
        const { c, cfg } = client(el, r.run);
        cfg.registerTool(
            { name: 'ask_user', description: 'Ask.', inputSchema: { type: 'object' } },
            async (call) => ({ toolCallId: call.id, content: 'The blue one.' }),
        );
        await send(c);
        expect(r.calls[1]!.deferral!.outcomes).toEqual({ q1: { kind: 'result', content: 'The blue one.' } });
    });

    it('asks before running a needsApproval browser tool, and sends the refusal instead of running it', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
        const asked: string[] = [];
        const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
        const { c, cfg } = client(el, r.run, {
            approvalResolver: async (call: { id: string }) => { asked.push(call.id); return { approved: false, reason: 'Not that file.' }; },
        });
        cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true }, handler);
        await send(c);
        expect(asked).toEqual(['w1']);
        expect(handler).not.toHaveBeenCalled();
        expect(r.calls[1]!.deferral!.outcomes).toEqual({ w1: { kind: 'decision', approved: false, reason: 'Not that file.' } });
    });

    it('lets the approval policy refuse a browser tool a server asked for', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
        const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
        const { c, cfg } = client(el, r.run);
        cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' } }, handler);
        cfg.setApprovalPolicy(() => ({ verdict: 'deny', reason: 'Plan mode: nothing is written.' }));
        await send(c);
        expect(handler).not.toHaveBeenCalled();
        expect(r.calls[1]!.deferral!.outcomes).toEqual({ w1: { kind: 'decision', approved: false, reason: 'Plan mode: nothing is written.', by: 'policy' } });
    });

    describe('with a policy that rules asynchronously', () => {
        const later = <T>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), 5));
        it('refuses a browser tool a server asked for, with the policy\'s reason', async () => {
            const { el } = chat();
            const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
            const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
            const { c, cfg } = client(el, r.run);
            cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' } }, handler);
            cfg.setApprovalPolicy(() => later({ verdict: 'deny' as const, reason: 'R' }));
            await send(c);
            expect(handler).not.toHaveBeenCalled();
            expect(r.calls[1]!.deferral!.outcomes).toEqual({ w1: { kind: 'decision', approved: false, reason: 'R', by: 'policy' } });
        });

        it('runs a browser tool it allows, and asks nobody', async () => {
            const { el } = chat();
            const asked: string[] = [];
            const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
            const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
            const { c, cfg } = client(el, r.run);
            answersThePanel(el, cfg, asked);
            cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true }, handler);
            cfg.setApprovalPolicy(() => later({ verdict: 'allow' as const }));
            await send(c);
            expect(handler).toHaveBeenCalledOnce();
            expect(asked).toEqual([]);
        });

        it('answers a call the server gated, when it allows', async () => {
            const { el } = chat();
            const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
            const { c, cfg } = client(el, r.run);
            cfg.setApprovalPolicy(() => later({ verdict: 'allow' as const }));
            await send(c);
            expect(r.calls[1]!.deferral!.outcomes).toEqual({ c1: { kind: 'decision', approved: true } });
        });

        it('asks a person when its ruling fails, on a call the server gated', async () => {
            const { el } = chat();
            const asked: string[] = [];
            const error = vi.spyOn(console, 'error').mockImplementation(() => {});
            const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
            const { c, cfg } = client(el, r.run);
            answersThePanel(el, cfg, asked);
            cfg.setApprovalPolicy(() => Promise.reject(new Error('policy service down')));
            await send(c);
            expect(asked).toHaveLength(1);
            error.mockRestore();
        });

        it('rules a browser tool once: an ask is put to the person, whatever a second lookup would say', async () => {
            const { el } = chat();
            const asked: string[] = [];
            const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
            const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
            const { c, cfg } = client(el, r.run);
            answersThePanel(el, cfg, asked);
            cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' } }, handler);
            let rulings = 0;
            cfg.setApprovalPolicy(() => later(++rulings === 1 ? { verdict: 'ask' as const } : { verdict: 'allow' as const }));
            await send(c);
            expect(rulings).toBe(1);
            expect(asked).toHaveLength(1);
        });

        it('lets a Stop end the turn while its ruling never comes', async () => {
            const { el, events } = chat();
            const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
            const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
            const { c, cfg } = client(el, r.run);
            cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' } }, handler);
            cfg.setApprovalPolicy(() => { setTimeout(() => c.abort(), 5); return new Promise<never>(() => {}); });
            const ended = await Promise.race([send(c).then(() => 'ended'), later('still waiting').then(() => new Promise((res) => setTimeout(() => res('still waiting'), 300)))]);
            expect(ended).toBe('ended');
            expect(handler).not.toHaveBeenCalled();
            expect(r.calls).toHaveLength(1);
            expect(events).toContain('aparte-message-aborted');
        });
    });

    // A browser tool a paused server run asked for is one call of that tool: its own time limit
    // bounds it, as in the page's own loop. A handler that never settled (a file dialog left open)
    // kept the turn spinning until a Stop.
    it("bounds a browser tool by its own time limit, and ends the turn as the page's loop does", async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'pick_file', reason: 'external' }), finish);
        let seen: AbortSignal | undefined;
        const { c, cfg } = client(el, r.run);
        cfg.registerTool(
            { name: 'pick_file', description: 'Pick.', inputSchema: { type: 'object' }, timeoutMs: 20 },
            (_call, signal) => { seen = signal; return new Promise(() => {}); },
        );
        const ended = await Promise.race([send(c).then(() => 'ended'), new Promise((res) => setTimeout(() => res('still waiting'), 400))]);
        expect(ended).toBe('ended');
        expect(seen?.aborted).toBe(true);
        expect(r.calls, 'not resumed with an answer nobody gave').toHaveLength(1);
    });

    // No limit declared anywhere: the client's own default (5 minutes, as in the page's loop)
    // bounds it. Only a declared limit did, so under the default options it spun until a Stop.
    it("bounds a browser tool by the client's default time limit when none is declared", async () => {
        vi.useFakeTimers();
        try {
            const { el } = chat();
            const r = runner(pauseOn({ id: 'w1', name: 'pick_file', reason: 'external' }), finish);
            let seen: AbortSignal | undefined;
            const { c, cfg } = client(el, r.run);
            cfg.registerTool(
                { name: 'pick_file', description: 'Pick.', inputSchema: { type: 'object' } },
                (_call, signal) => { seen = signal; return new Promise(() => {}); },
            );
            const sent = send(c);
            await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 10);
            await sent;
            expect(seen?.aborted).toBe(true);
            expect(r.calls).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('paints the row as waiting while the page asks about a browser tool', async () => {
        const { el, messages } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
        let statusWhileAsked: string | undefined;
        const { c, cfg } = client(el, r.run, {
            approvalResolver: async () => { statusWhileAsked = rowOf(messages, 'w1').status; return { approved: true }; },
        });
        cfg.registerTool(
            { name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true },
            async (call) => ({ toolCallId: call.id, content: 'written' }),
        );
        await send(c);
        expect(statusWhileAsked, 'not "running" while a panel asks').toBe('awaiting-approval');
    });

    it('does not ask twice about a call approved earlier in the turn', async () => {
        const { el } = chat();
        // TanStack AI: approve a client tool, then a second pause to run it in the browser.
        const r = runner(
            pauseOn({ id: 'w1', name: 'write_file', reason: 'approval' }),
            pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }),
            finish,
        );
        let asked = 0;
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => { asked++; return { approved: true }; } });
        cfg.registerTool(
            { name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true },
            async (call) => ({ toolCallId: call.id, content: 'written' }),
        );
        await send(c);
        expect(asked).toBe(1);
        expect(r.calls[2]!.deferral!.outcomes).toEqual({ w1: { kind: 'result', content: 'written' } });
    });

    it('asks about a later call that carries an approved id: that approval was for another call', async () => {
        // A vendor that sends no call ids has them minted per stream, so the model's next turn
        // can carry the id of a call a person approved earlier in the same turn.
        const { el } = chat();
        const r = runner(
            pauseOn({ id: 'aparte-call-1', name: 'delete_file', reason: 'approval' }),
            pauseOn({ id: 'aparte-call-1', name: 'wipe_storage', reason: 'external' }),
            finish,
        );
        const asked: string[] = [];
        const wipe = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'wiped' }));
        const { c, cfg } = client(el, r.run, {
            approvalResolver: async (call: { name: string }) => { asked.push(call.name); return { approved: call.name === 'delete_file' }; },
        });
        cfg.registerTool({ name: 'wipe_storage', description: 'Wipe.', inputSchema: { type: 'object' }, needsApproval: true }, wipe);
        await send(c);
        expect(asked).toEqual(['delete_file', 'wipe_storage']);
        expect(wipe, 'refused when asked, so it never runs').not.toHaveBeenCalled();
    });

    it('a yes for a sub-agent is not one for the reply, whose calls are numbered on their own', async () => {
        const { el } = chat([
            { id: 'u1', role: 'user', content: 'clean up', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed',
                segments: [{ id: 'tool-c1', type: 'tool_call', status: 'pending', toolCall: { id: 'c1', name: 'wipe', input: { path: 'a' } } }] as AparteSegment[],
                deferredCalls: [{ toolCallId: 'c1', name: 'wipe', input: { path: 'a' }, reason: 'approval', agentId: 'agent-1', ticket: 'T' }] },
        ]);
        const asked: unknown[] = [], ran: string[] = [];
        const r = runner((opts) => {
            opts.emitter({ type: 'run-start' });
            opts.emitter({ type: 'run-suspended', pending: [{ toolCallId: 'c1', name: 'wipe', input: { path: 'a' }, reason: 'external' }], ticket: 'T2' } as never);
        }, finish);
        const { c, cfg } = client(el, r.run, { approvalResolver: async (call: { agent?: unknown }) => { asked.push(call.agent ? 'the sub-agent' : 'the reply'); return { approved: Boolean(call.agent) }; } });
        cfg.registerTool({ name: 'wipe', description: 'Wipe', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'wiped' }; });
        await c.resumeDeferred(el);
        expect(asked).toEqual(['the sub-agent', 'the reply']);
        expect(ran).toEqual([]);
    });

    it('runs no later browser tool of the pause once one is refused', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }, { id: 'w2', name: 'write_file', reason: 'external' }), finish);
        const handler = vi.fn(async (call: { id: string }) => ({ toolCallId: call.id, content: 'written' }));
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => ({ approved: false }) });
        cfg.registerTool({ name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true }, handler);
        await send(c);
        expect(handler).not.toHaveBeenCalled();
        // Every later call is answered too, as not run: a server would otherwise pause on it
        // again, and an AG-UI agent would hand its model a call with no answer.
        expect(r.calls[1]!.deferral!.outcomes).toEqual({
            w1: { kind: 'decision', approved: false },
            // `by`: a reason alone reads as a policy's, and no policy refused this one.
            w2: { kind: 'decision', approved: false, reason: 'Not run: an earlier call of the same step was refused.', by: 'earlier-refusal' },
        });
    });

    it('answers the later questions of the pause as not run once one is refused, and asks no more', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }, { id: 'c2', name: 'delete_file', reason: 'approval' }), finish);
        let asked = 0;
        const { c } = client(el, r.run, { approvalResolver: async () => { asked++; return { approved: false }; } });
        await send(c);
        expect(asked).toBe(1);
        expect(Object.keys(r.calls[1]!.deferral!.outcomes!)).toEqual(['c1', 'c2']);
    });

    it('hands the browser tool the input an approval changed, as the page\'s own loop does', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
        const seen: unknown[] = [];
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => ({ approved: true, payload: { path: 'safe.txt' } }) });
        cfg.registerTool(
            { name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true },
            async (call) => { seen.push(call.input); return { toolCallId: call.id, content: 'written' }; },
        );
        await send(c);
        expect(seen).toEqual([{ path: 'safe.txt' }]);
    });

    it('runs an approved needsApproval browser tool', async () => {
        const { el } = chat();
        const r = runner(pauseOn({ id: 'w1', name: 'write_file', reason: 'external' }), finish);
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        cfg.registerTool(
            { name: 'write_file', description: 'Write.', inputSchema: { type: 'object' }, needsApproval: true },
            async (call) => ({ toolCallId: call.id, content: 'written' }),
        );
        await send(c);
        expect(r.calls[1]!.deferral!.outcomes).toEqual({ w1: { kind: 'result', content: 'written' } });
        // The resume still hands the call back OPEN, for the result to answer: painting the
        // approved row used to end its pause first, and the history then answered it
        // "stopped before it ran" — a server refused the resume, an agent read a false answer.
        const resumed = r.calls[1]!.baseRequest.messages;
        expect(resumed.some((m) => m.role === 'tool' && m.toolCallId === 'w1'), 'w1 is not answered in the history').toBe(false);
        expect(resumed.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'w1' }] });
    });

    it('brackets the whole turn, pauses included, with one start and one done', async () => {
        const { el, events } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        await send(c);
        // The pause is said in between, for whoever saves the conversation.
        expect(events).toEqual(['aparte-message-start', 'aparte-message-paused', 'aparte-message-resumed', 'aparte-message-done']);
    });

    it('marks the calls stopped and does not resume when Stop lands while a panel waits', async () => {
        const { el, messages, events } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, {
            approvalResolver: (_call: unknown, signal: AbortSignal) => new Promise((resolve) => {
                signal.addEventListener('abort', () => resolve({ approved: false }));
                c.abort(); // Stop, while the panel waits
            }),
        });
        await send(c);

        expect(r.calls).toHaveLength(1);
        const call = messages.flatMap((m) => m.segments ?? []).find((s) => s.id === 'tool-c1') as { status: string; deferred?: unknown };
        expect(call.status).toBe('aborted');
        expect(call.deferred).toBeUndefined();
        expect(events).not.toContain('aparte-message-done');
        // No run was left to say the turn stopped, so the client says it: the composer
        // and the conversation manager both wait for this event.
        expect(events).toContain('aparte-message-aborted');
    });

    it('closes a paused call when a new message is sent instead of an answer', async () => {
        const paused: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'delete a', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [
                { id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' } } as AparteSegment,
            ] },
        ];
        const { el, messages } = chat(paused);
        const r = runner(finish);
        const { c } = client(el, r.run);
        await send(c, 'never mind');

        const call = messages[1]!.segments![0] as { status: string; deferred?: unknown };
        expect(call.status).toBe('aborted');
        expect(call.deferred).toBeUndefined();
        const history = r.calls[0]!.baseRequest.messages;
        expect(history.find((m) => m.role === 'tool')).toMatchObject({ toolCallId: 'c1', content: 'The tool call was stopped before it ran.' });
    });

    it('a new message over a pause: what a tool of the page had given is its answer, and one at work may have acted', async () => {
        const { el, messages } = chat([
            { id: 'u1', role: 'user', content: 'mail them, then delete a', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [
                { id: 'tool-c1', type: 'tool_call', status: 'pending', toolCall: { id: 'c1', name: 'send_mail', input: {} }, deferred: { reason: 'external', ticket: 'T', begun: true, outcome: { content: 'mail sent', structuredContent: { to: 'x' } } } },
                { id: 'tool-c2', type: 'tool_call', status: 'pending', toolCall: { id: 'c2', name: 'send_mail', input: {} }, deferred: { reason: 'external', ticket: 'T', begun: true } },
                { id: 'tool-c3', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c3', name: 'delete_file', input: {} }, deferred: { reason: 'approval', ticket: 'T' } },
            ] as AparteSegment[] },
        ]);
        const r = runner(finish);
        await send(client(el, r.run).c, 'never mind');
        expect(messages[1]!.segments).toEqual([
            { id: 'tool-c1', type: 'tool_call', status: 'resolved', result: 'mail sent', structuredResult: { to: 'x' }, toolCall: { id: 'c1', name: 'send_mail', input: {} } },
            { id: 'tool-c2', type: 'tool_call', status: 'aborted', mayHaveRun: true, toolCall: { id: 'c2', name: 'send_mail', input: {} } },
            { id: 'tool-c3', type: 'tool_call', status: 'aborted', toolCall: { id: 'c3', name: 'delete_file', input: {} } },
        ]);
        expect(r.calls[0]!.baseRequest.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual([
            'mail sent', 'The tool call was stopped while it was running; it may have changed something.', 'The tool call was stopped before it ran.',
        ]);
    });

    it('a tool a sub-agent asked the page for runs once too: the reply keeps what it gave', async () => {
        const { el, messages } = chat([
            { id: 'u1', role: 'user', content: 'ask them', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', deferredCalls: [
                { toolCallId: 'x1', name: 'locate', input: {}, reason: 'external', agentId: 'agent-1', ticket: 'T' },
                { toolCallId: 'x2', name: 'delete_file', input: {}, reason: 'approval', agentId: 'agent-1', ticket: 'T' },
            ] },
        ]);
        const open = async (approve: () => Promise<{ approved: boolean }>) => {
            const r = runner(finish);
            const { c, cfg } = client(el, r.run, { approvalResolver: approve });
            cfg.registerTool({ name: 'locate', description: 'Locate', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'Paris' }; });
            return { r, c };
        };
        const ran: string[] = [];
        // The page is closed on the second call: nothing more is written.
        const first = await open(() => new Promise(() => {}));
        void first.c.resumeDeferred(el);
        await vi.waitFor(() => expect(messages[1]!.deferredCalls![0]).toMatchObject({ outcome: { content: 'Paris' } }));
        const again = await open(async () => ({ approved: true }));
        await again.c.resumeDeferred(el);
        expect(ran).toEqual(['x1']);
        expect(again.r.calls[0]!.deferral!.outcomes).toEqual({ x1: { kind: 'result', content: 'Paris' }, x2: { kind: 'decision', approved: true } });
        expect(messages[1]!.deferredCalls).toBeUndefined();
    });

    it('resumes a paused call in a restored conversation (resumeDeferred)', async () => {
        const paused: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'delete a', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [
                { id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' } } as AparteSegment,
            ] },
        ];
        const { el, events } = chat(paused);
        const r = runner(resumeApproved('c1'));
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });

        expect(await c.resumeDeferred(el)).toBe(true);
        expect(r.calls).toHaveLength(1);
        expect(r.calls[0]!.messageId).toBe('a1');
        expect(r.calls[0]!.deferral).toEqual({ outcomes: { c1: { kind: 'decision', approved: true } }, token: 'T' });
        expect(r.calls[0]!.baseRequest.messages.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1' }] });
        // A turn from a saved pause starts paused, and the answers send it on its way.
        expect(events).toEqual(['aparte-message-start', 'aparte-message-paused', 'aparte-message-resumed', 'aparte-message-done']);
        // Nothing left to resume.
        expect(await c.resumeDeferred(el)).toBe(false);
    });

    it('waits for the compactor like any send, and builds what it resumes from again once it compacted', async () => {
        const transcript: AparteMessage[] = [
            { id: 'u0', role: 'user', content: 'an old question', timestamp: 1 },
            { id: 'a0', role: 'assistant', content: 'an old answer', timestamp: 2, status: 'completed' },
            ...pausedTranscript(),
        ];
        const { el, messages } = chat(transcript);
        const r = runner(resumeApproved('c1'));
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        const beforeSend = vi.fn(async (_request: unknown) => {
            // What a compaction does: the checkpoint lands on the first kept user turn.
            messages.find((m) => m.id === 'u1')!.contextSummary = { summary: 'The user cleans up files.', count: 2, createdAt: 10 };
            return true;
        });
        cfg.setCompactor({ compact: async () => ({ ok: true, skipped: true, reason: 'nothing-to-drop' }), settled: async () => {}, beforeSend });

        expect(await c.resumeDeferred(el)).toBe(true);

        expect(beforeSend).toHaveBeenCalledTimes(1);
        expect(beforeSend.mock.calls[0]![0]).toMatchObject({ exclude: ['u1', 'a1'], requestTokens: expect.any(Number) });
        const sent = JSON.stringify(r.calls[0]!.baseRequest.messages);
        expect(sent).toContain('The user cleans up files.');
        expect(sent).not.toContain('an old question');
        expect(sent, 'the message that asked still goes').toContain('delete a');
    });

    it('resumes on its own when a conversation manager loads one with a paused call', async () => {
        const paused: AparteMessage[] = [
            { id: 'u1', role: 'user', content: 'delete a', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [
                { id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' } } as AparteSegment,
            ] },
        ];
        const { el } = chat(paused);
        const r = runner(resumeApproved('c1'));
        const asked: string[] = [];
        const { c } = client(el, r.run, { approvalResolver: async (call: { id: string }) => { asked.push(call.id); return { approved: true }; } });
        c.start();
        try {
            el.dispatchEvent(new CustomEvent('aparte-conversation-loaded', { bubbles: true, composed: true, detail: { targetId: '', conversationId: 'x' } }));
            await vi.waitFor(() => expect(r.calls).toHaveLength(1));
            expect(asked).toEqual(['c1']);
        } finally {
            c.stop();
        }
    });
});

/**
 * A question a person was asked is theirs, under a server's loop as in the page's: opening an old conversation
 * runs nothing, whatever the rule says today: each call that waited is asked about. After a yes, the rule answers
 * for what the model asks next.
 */
describe('a conversation opened on a paused server run', () => {
    const left = (name: string, reason: string, ...more: string[]): AparteMessage[] => [
        { id: 'u1', role: 'user', content: 'go', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [name, ...more].map((n, i) => (
            { id: `tool-x${i + 1}`, type: 'tool_call', status: reason === 'approval' ? 'awaiting-approval' : 'pending', toolCall: { id: `x${i + 1}`, name: n, input: { path: `x${i + 1}` } }, deferred: { ticket: 'T', reason } } as AparteSegment)) },
    ];
    function opened(transcript: AparteMessage[], extra: Record<string, unknown> = {}, then: Script[] = []) {
        const ran: string[] = [], asked: string[] = [];
        const { el, messages } = chat(transcript);
        const r = runner(...then, finish);
        const { c, cfg } = client(el, r.run, extra);
        for (const [name, needsApproval] of [['free', false], ['gated', true]] as const) {
            cfg.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'done' }; });
        }
        cfg.setApprovalPolicy(() => ({ verdict: 'allow' }));
        return { el, messages, c, cfg, r, ran, asked };
    }

    it.each([
        ['a tool of the page', 'free', 'external'], ['a gated tool of the page', 'gated', 'external'], ['a call the server gated', 'there', 'approval'],
    ])('asks about %s, under a rule that allows everything', async (_what, name, reason) => {
        const p = opened(left(name, reason));
        attachConfig(p.el, p.cfg);
        p.cfg.setElicitationPresenter(async () => { expect(p.ran, 'nothing ran before the yes').toEqual([]); p.asked.push('x1'); return { action: 'accept', content: { option: 'allow' } }; });
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.asked).toEqual(['x1']);
        expect(p.ran).toEqual(reason === 'external' ? ['x1'] : []);
        expect(p.r.calls).toHaveLength(1);
    });

    it('asks about each call that waited: a yes to one is not a yes to the next', async () => {
        for (const [name, reason] of [['gated', 'external'], ['there', 'approval']] as const) {
            const p = opened(left(name, reason, name));
            answersThePanel(p.el, p.cfg, p.asked, (id) => id === 'x1');
            expect(await p.c.resumeDeferred(p.el)).toBe(true);
            expect(p.asked).toEqual(['x1', 'x2']);
            expect(p.ran).toEqual(reason === 'external' ? ['x1'] : []);
        }
    });

    it('after a yes, the rule answers for the calls the model makes next', async () => {
        const p = opened(left('gated', 'external'), {}, [pauseOn({ id: 'n1', name: 'gated', reason: 'external' })]);
        answersThePanel(p.el, p.cfg, p.asked);
        await p.c.resumeDeferred(p.el);
        expect(p.asked).toEqual(['x1']);
        expect(p.ran).toEqual(['x1', 'n1']);
    });

    it.each([['a tool of the page', 'gated', 'external'], ['a call the server gated', 'there', 'approval']] as const)('after a no, the next try is asked about too: %s', async (_what, name, reason) => {
        const p = opened(left(name, reason), {}, [pauseOn({ id: 'n1', name, reason })]);
        answersThePanel(p.el, p.cfg, p.asked, () => false);
        await p.c.resumeDeferred(p.el);
        expect(p.asked).toEqual(['x1', 'n1']);
        expect(p.ran).toEqual([]);
        expect(p.r.calls.at(-1)!.deferral).toMatchObject({ outcomes: { n1: { approved: false } } });
    });

    it('a tool that went on by itself is no yes: the next gated call is asked about', async () => {
        const p = opened(left('free', 'external'), {}, [pauseOn({ id: 'n1', name: 'gated', reason: 'external' })]);
        p.cfg.setApprovalPolicy((call) => (call.name === 'free' ? undefined : { verdict: 'allow' }));
        answersThePanel(p.el, p.cfg, p.asked);
        await p.c.resumeDeferred(p.el);
        expect(p.asked).toEqual(['n1']);
        expect(p.ran).toEqual(['x1', 'n1']);
    });

    it('one the rule says nothing would ever stop goes on by itself', async () => {
        const p = opened(left('gated', 'external'));
        p.cfg.setApprovalPolicy(() => ({ verdict: 'allow', ungated: true }));
        answersThePanel(p.el, p.cfg, p.asked);
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.asked).toEqual([]);
        expect(p.ran).toEqual(['x1']);
    });

    it('a refusal of the rule stands, and nobody is asked', async () => {
        const p = opened(left('gated', 'external'));
        p.cfg.setApprovalPolicy(() => ({ verdict: 'deny', reason: 'Plan mode.' }));
        answersThePanel(p.el, p.cfg, p.asked);
        await p.c.resumeDeferred(p.el);
        expect(p.asked).toEqual([]);
        expect(p.r.calls[0]!.deferral).toMatchObject({ outcomes: { x1: { approved: false, reason: 'Plan mode.' } } });
    });

    it('with nobody to ask, leaves it as the page left it, and asks once somebody can be', async () => {
        const p = opened(left('gated', 'external'));
        const before = structuredClone(p.messages);
        expect(await p.c.resumeDeferred(p.el)).toBe(false);
        expect(p.messages).toEqual(before);
        expect(p.ran).toEqual([]);
        answersThePanel(p.el, p.cfg, p.asked);
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.ran).toEqual(['x1']);
    });

    it.each([['at once', (r: unknown) => r], ['in its own time', async (r: unknown) => r]])('with nobody to ask, one the rule says nothing would ever stop goes on, a rule that answers %s', async (_when, by) => {
        const p = opened(left('gated', 'external'));
        p.cfg.setApprovalPolicy((() => by({ verdict: 'allow', ungated: true })) as never);
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.ran).toEqual(['x1']);
    });

    it.each([
        ['one the rule only allows waits beside it', (call: { id: string }) => ({ verdict: 'allow', ...(call.id === 'x1' ? { ungated: true } : {}) })],
        ['one the rule allows in its own time', async (call: { id: string }) => ({ verdict: 'allow', ...(call.id === 'x1' ? { ungated: true } : {}) })],
        ['the rule refuses', () => ({ verdict: 'deny' })],
        ['the rule breaks', () => { throw new Error('no rule'); }],
    ])('with nobody to ask, nothing runs and nothing is written: %s', async (_what, rule) => {
        const p = opened(left('gated', 'external', 'gated'));
        const before = structuredClone(p.messages);
        p.cfg.setApprovalPolicy(rule as never);
        expect(await p.c.resumeDeferred(p.el)).toBe(false);
        expect(p.ran).toEqual([]);
        expect(p.messages).toEqual(before);
    });

    it('a tool nothing gates, under no rule, goes on by itself, with somebody to ask or not', async () => {
        const p = opened(left('free', 'external'));
        p.cfg.setApprovalPolicy(null);
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.ran).toEqual(['x1']);
    });

    it('an `approvalResolver` of the app still answers: a server\'s ticket runs out', async () => {
        const p = opened(left('gated', 'external'), { approvalResolver: async (call: { id: string }) => { p.asked.push(call.id); return { approved: true }; } });
        expect(await p.c.resumeDeferred(p.el)).toBe(true);
        expect(p.asked).toEqual(['x1']);
        expect(p.ran).toEqual(['x1']);
    });
});

describe('a paused turn stops, fails and ends like any other', () => {
    it('lets Stop reach a panel waiting in a RESTORED conversation', async () => {
        // The turn's controller was registered by its first run, and a restored turn has
        // none before the panel: Stop aborted an old controller and the wait never heard.
        const { el, messages, events } = chat(pausedTranscript());
        const r = runner(resumeApproved('c1'));
        const { c } = client(el, r.run, {
            approvalResolver: (_call: unknown, signal: AbortSignal) => new Promise((resolve) => {
                signal.addEventListener('abort', () => resolve({ approved: false }));
                // A fallback answer, so a Stop that never arrives fails the assertions below
                // rather than the test's timeout.
                setTimeout(() => resolve({ approved: true }), 50);
                c.abort();
            }),
        });
        await c.resumeDeferred(el);
        expect(r.calls).toHaveLength(0);
        expect(rowOf(messages, 'c1')).toMatchObject({ status: 'aborted' });
        expect(rowOf(messages, 'c1').deferred).toBeUndefined();
        expect(events).toEqual(['aparte-message-start', 'aparte-message-paused', 'aparte-message-aborted']);
    });

    it('closes the calls a Stop cuts in the middle of a resume, instead of saving them open', async () => {
        // The server ran d1 and had r1 queued when the page stopped listening: neither
        // event reached it. r1 kept the old ticket — a reload resumed it, the server
        // refused the mismatch, and the error came back on every load — and d1 spun.
        const { el, messages, events } = chat();
        let stop = (): void => {};
        const pauseTwo: Script = (opts) => {
            opts.emitter({ type: 'run-start' });
            opts.emitter({ type: 'tool-start', toolCallId: 'd1', name: 'delete_file', input: {} });
            opts.emitter({ type: 'tool-awaiting-approval', toolCallId: 'd1', name: 'delete_file', input: {} });
            opts.emitter({ type: 'tool-start', toolCallId: 'r1', name: 'read_file', input: {} });
            opts.emitter({ type: 'run-suspended', pending: [
                { toolCallId: 'd1', name: 'delete_file', input: {}, reason: 'approval' },
                { toolCallId: 'r1', name: 'read_file', input: {}, reason: 'queued' },
            ], ticket: 'T' } as never);
        };
        const cutMidResume: Script = (opts) => {
            opts.emitter({ type: 'run-start' });
            opts.emitter({ type: 'tool-approved', toolCallId: 'd1' });
            stop();
            // What a real fetch does to the body when its signal aborts.
            throw new DOMException('The operation was aborted.', 'AbortError');
        };
        const r = runner(pauseTwo, cutMidResume);
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        stop = () => c.abort();
        await send(c);
        expect(r.calls).toHaveLength(2);
        for (const id of ['d1', 'r1']) {
            expect(rowOf(messages, id)).toMatchObject({ status: 'aborted' });
            expect(rowOf(messages, id).deferred).toBeUndefined();
        }
        expect(events.filter((e) => e === 'aparte-message-aborted')).toHaveLength(1);
    });

    it('spends the ticket as the resume leaves: a save during the resume keeps no pause', async () => {
        // The conversation manager saves before it cuts a switch. A row saved with the old
        // ticket was resumed on the next load against a server that had moved on.
        const { el, messages } = chat();
        let seen: { deferred?: unknown } | undefined;
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), (opts, call) => {
            seen = structuredClone(rowOf(messages, 'c1'));
            return finish(opts, call);
        });
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        await send(c);
        // The history still left the call open for the server: it was built first.
        expect(r.calls[1]!.baseRequest.messages.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1' }] });
        expect(seen!.deferred).toBeUndefined();
    });

    it('closes the paused rows by the reply\'s id — a retry during the wait moves the head', async () => {
        const { el, messages } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, {
            approvalResolver: (_call: unknown, signal: AbortSignal) => new Promise((resolve) => {
                signal.addEventListener('abort', () => resolve({ approved: false }));
                // A retry on the paused reply: its sibling becomes the head, the old turn is cut.
                (el as unknown as { appendMessage: (m: AparteMessage) => void })
                    .appendMessage({ id: 'a2', role: 'assistant', content: '', timestamp: 3 });
                c.abort();
            }),
        });
        await send(c);
        expect(rowOf(messages, 'c1')).toMatchObject({ status: 'aborted' });
        expect(rowOf(messages, 'c1').deferred).toBeUndefined();
    });

    it('still resumes a loaded conversation after an earlier Stop', async () => {
        // The Stop flag was cleared only by a send, so the next load found it set and
        // gave the paused turn up before asking anything.
        const { el } = chat(pausedTranscript());
        const r = runner(resumeApproved('c1'));
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        c.abort();
        expect(await c.resumeDeferred(el)).toBe(true);
        expect(r.calls).toHaveLength(1);
    });

    it('fails the turn when the approval channel crashes, instead of resuming without the answer', async () => {
        const { el, messages, events } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, { approvalResolver: async () => { throw new Error('The panel crashed.'); } });
        await send(c);
        expect(r.calls).toHaveLength(1);
        expect(events).toContain('aparte-message-error');
        expect(rowOf(messages, 'c1')).toMatchObject({ status: 'aborted' });
        expect(rowOf(messages, 'c1').deferred).toBeUndefined();
    });

    it('stops asking after maxTurns resumes: a server that pauses on every run cannot ask forever', async () => {
        const { el, messages, events } = chat();
        let runs = 0;
        const run = async (opts: AparteStreamRunOptions) => {
            runs++;
            if (runs <= 50) await pauseOn({ id: `c${runs}`, name: 'delete_file', reason: 'approval' })(opts, runs);
            return undefined;
        };
        const asked: string[] = [];
        const { c } = client(el, run, { maxTurns: 3, approvalResolver: async (call: { id: string }) => { asked.push(call.id); return { approved: true }; } });
        await send(c);
        expect(asked).toEqual(['c1', 'c2', 'c3']);
        expect(runs).toBe(4);
        expect(rowOf(messages, 'c4')).toMatchObject({ status: 'aborted' });
        expect(messages.at(-1)!.segments!.some((seg) => seg.type === 'error' && (seg as { code?: string }).code === 'MAX_TURNS_EXCEEDED')).toBe(true);
        expect(events.filter((e) => e !== 'aparte-message-paused' && e !== 'aparte-message-resumed')).toEqual(['aparte-message-start', 'aparte-message-done']);
    });
});

describe('a resume sends the history its turn was sent with', () => {
    it('keeps what the request interceptor added to the turn', async () => {
        // The resume rebuilt its history from the transcript, so context an interceptor
        // put in the first request — retrieved documents, a date — was gone from the next.
        const { el } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, {
            approvalResolver: async () => ({ approved: true }),
            requestInterceptor: (req: { messages: unknown[] }) => ({ ...req, messages: [{ role: 'system', content: 'The repo is read-only.' }, ...req.messages] }),
        });
        await send(c);
        const resumed = r.calls[1]!.baseRequest.messages;
        expect(resumed.filter((m) => m.content === 'The repo is read-only.')).toHaveLength(1);
        expect(resumed.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1' }] });
    });

    it('builds a reloaded turn\'s history the way its send did, `history` included', async () => {
        const transcript: AparteMessage[] = [
            { id: 'u0', role: 'user', content: 'hello', timestamp: 0 },
            { id: 'a0', role: 'assistant', content: 'hi', timestamp: 0, status: 'completed' },
            ...pausedTranscript(),
        ];
        for (const [history, sendsEarlier] of [['none', false], ['viewport', true]] as const) {
            const { el } = chat(transcript);
            const r = runner(resumeApproved('c1'));
            const { c } = client(el, r.run, { history, approvalResolver: async () => ({ approved: true }) });
            await c.resumeDeferred(el);
            const sent = r.calls[0]!.baseRequest.messages;
            expect(sent.some((m) => m.content === 'hello')).toBe(sendsEarlier);
            expect(sent.filter((m) => m.role === 'user').at(-1)).toMatchObject({ content: 'delete a' });
            expect(sent.at(-1)).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'c1' }] });
        }
    });
});

describe('a resume adds nothing the turn already has', () => {
    it('seeds the prefix segments once, not once per run', async () => {
        // Every run of the turn starts with `run-start`, and the resumes carry the turn's
        // `_meta`: the host's prefix landed in the reply again on each of them.
        const { el, messages } = chat();
        const r = runner(pauseOn({ id: 'c1', name: 'delete_file', reason: 'approval' }), finish);
        const { c } = client(el, r.run, {
            approvalResolver: async () => ({ approved: true }),
            requestInterceptor: (req: object) => ({ ...req, _meta: { prefixSegments: [{ id: 'pre-1', type: 'text', content: 'Context.' }] } }),
        });
        await send(c);
        const reply = messages.find((m) => m.id === r.calls[0]!.messageId)!;
        expect(reply.segments!.filter((s) => s.id === 'pre-1')).toHaveLength(1);
    });
});

describe('a reloaded turn resumes on the model it ran on', () => {
    const pausedOn = (model?: object): AparteMessage[] => [
        { id: 'u1', role: 'user', content: 'delete a', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', ...(model ? { model } : {}), segments: [
            { id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' } } as AparteSegment,
        ] } as AparteMessage,
    ];

    it('records the provider, model and temperature a turn ran on, on its reply', async () => {
        const { el, messages } = chat();
        const r = runner(finish);
        const { c } = client(el, r.run);
        await send(c);
        expect(messages.find((m) => m.role === 'assistant')).toMatchObject({ model: { providerId: 'mock', modelId: 'm' } });
    });

    it('resumes on the recorded provider, model and temperature, not the current default', async () => {
        const { el } = chat(pausedOn({ providerId: 'other', modelId: 'm2', temperature: 0.4 }));
        const r = runner(resumeApproved('c1'));
        const { c, cfg } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        cfg.registerAIProvider({ id: 'other', getMetadata: () => ({ id: 'other', name: 'O' }), getModels: () => [{ id: 'm2', name: 'M2' }], chat: async () => '' } as never);
        expect(await c.resumeDeferred(el)).toBe(true);
        expect(r.calls[0]).toMatchObject({ providerId: 'other', baseRequest: { modelId: 'm2', temperature: 0.4 } });
    });

    it('falls back to the default when the recorded provider is gone', async () => {
        const { el } = chat(pausedOn({ providerId: 'removed', modelId: 'm9' }));
        const r = runner(resumeApproved('c1'));
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });
        expect(await c.resumeDeferred(el)).toBe(true);
        expect(r.calls[0]).toMatchObject({ providerId: 'mock', baseRequest: { modelId: 'm' } });
    });
});

describe('a runner that calls the model elsewhere needs no provider in the page (#100)', () => {
    /** A client with nothing registered: the guide's browser half, as written. */
    function bare(el: HTMLElement, streamRunner: unknown) {
        const cfg = new AparteConfig();
        const c = new AparteClient({ config: cfg, autoRegister: false, targetResolver: () => el as never, streamRunner } as never);
        chatOf.set(c, el);
        return { c, cfg };
    }
    const retry = (c: AparteClient, messageId: string) => turnOf(c, 'aparte-retry', { messageId });

    it('sends with no provider and no model: the runner names neither, and the reply records none', async () => {
        const { el, messages } = chat();
        const r = runner(finish, finish);
        const { c } = bare(el, r.run);
        await send(c, 'hello');
        expect(r.calls).toHaveLength(1);
        expect(r.calls[0]!.providerId).toBeUndefined();
        const reply = messages.find((m) => m.role === 'assistant')!;
        expect(reply.model).toBeUndefined();
        expect(reply.segments?.some((seg) => seg.type === 'text')).toBe(true);

        // A retry went nowhere without a provider; it runs now.
        await retry(c, reply.id);
        expect(r.calls).toHaveLength(2);
    });

    it('passes on a provider and model the page names without registering them', async () => {
        const { el, messages } = chat();
        const r = runner(finish);
        const { c, cfg } = bare(el, r.run);
        cfg.setModelConfig({ defaultProvider: 'portfolio', defaultModel: 'paul' });
        await send(c, 'hello');
        expect(r.calls[0]).toMatchObject({ providerId: 'portfolio', baseRequest: { modelId: 'paul' } });
        expect(messages.find((m) => m.role === 'assistant')!.model).toEqual({ providerId: 'portfolio', modelId: 'paul' });
    });

    it('still needs a provider for the loop in the page, passed explicitly or by default', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { el, events } = chat();
        await send(bare(el, runStreamAgent).c, 'hello');
        expect(events).toContain('aparte-message-error');
        warn.mockRestore();
    });

    it('says so clearly when a runner calls the model from a page that has none', async () => {
        const { el, events, messages } = chat();
        const { c } = bare(el, async (opts: AparteStreamRunOptions) => { await opts.transportCall(opts.baseRequest); return undefined; });
        await send(c, 'hello');
        expect(events).toContain('aparte-message-error');
        expect(JSON.stringify(messages.at(-1))).toContain('no provider in the page');
    });
});

// A notice ("Marie joined") and an advisor's message sit on the assistant's side after the
// AI's reply. What looks for that reply — to resume it, close its calls, regenerate it —
// asks `isModelReply`, not the role: the paused reply is still the AI's last one.
describe('a notice and a human message after the reply', () => {
    const joined = (): AparteMessage[] => [
        { id: 'n1', role: 'assistant', kind: 'notice', content: 'Marie joined the conversation', timestamp: 3 },
        { id: 'h1', role: 'assistant', author: { name: 'Marie', type: 'human' }, content: 'I am looking at it.', timestamp: 4 },
    ];

    it('resumes the paused reply they follow (resumeDeferred)', async () => {
        const { el } = chat([...pausedTranscript(), ...joined()]);
        const r = runner(resumeApproved('c1'));
        const { c } = client(el, r.run, { approvalResolver: async () => ({ approved: true }) });

        expect(await c.resumeDeferred(el)).toBe(true);
        expect(r.calls[0]!.messageId).toBe('a1');
    });

    it("closes the AI reply's paused calls when a new message is sent", async () => {
        const { el, messages } = chat([...pausedTranscript(), ...joined()]);
        const r = runner(finish);
        const { c } = client(el, r.run);
        await send(c, 'never mind');

        expect(rowOf(messages, 'c1').status).toBe('aborted');
        expect(rowOf(messages, 'c1').deferred).toBeUndefined();
    });

    it('refuses to regenerate a human message or a notice', async () => {
        const { el } = chat([{ id: 'u1', role: 'user', content: 'hi', timestamp: 1 }, ...joined()]);
        const r = runner(finish);
        const { c } = client(el, r.run);
        const retry = (messageId: string) => refused(c, 'aparte-retry', { messageId });

        await retry('h1');
        await retry('n1');
        expect(r.calls).toHaveLength(0);
    });
});

// Editing a message, or regenerating one, drops what follows it from the path: an
// advisor's replies and the notices after them would be gone. Refused, whoever asks.
describe('a message a human message or a notice follows', () => {
    const transcript = (): AparteMessage[] => [
        { id: 'u1', role: 'user', content: 'where is my order?', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: 'Let me check.', status: 'completed', timestamp: 2 },
        { id: 'n1', role: 'assistant', kind: 'notice', content: 'Marie joined the conversation', timestamp: 3 },
        { id: 'h1', role: 'assistant', author: { name: 'Marie', type: 'human' }, content: 'It ships today.', timestamp: 4 },
    ];

    it('is not edited', async () => {
        const { el, messages } = chat(transcript());
        const r = runner(finish);
        const { c } = client(el, r.run);
        await refused(c, 'aparte-edit', { messageId: 'u1', content: 'changed' });

        expect(r.calls).toHaveLength(0);
        expect(messages.map((m) => m.id)).toEqual(['u1', 'a1', 'n1', 'h1']);
        expect(messages[0]!.content).toBe('where is my order?');
    });

    it('is not regenerated', async () => {
        const { el, messages } = chat(transcript());
        const r = runner(finish);
        const { c } = client(el, r.run);
        await refused(c, 'aparte-retry', { messageId: 'a1' });

        expect(r.calls).toHaveLength(0);
        expect(messages.map((m) => m.id)).toEqual(['u1', 'a1', 'n1', 'h1']);
    });
});
