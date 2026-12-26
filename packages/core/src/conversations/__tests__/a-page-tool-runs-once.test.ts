// @vitest-environment jsdom
/**
 * A tool of the page asked for by a loop on a server, while another call of the same step waits for the person.
 *
 * What it gave was held by the turn alone: opened again, the conversation ran the tool a second time (an
 * e-mail left once per opening), and a Stop told the model that it "was stopped before it ran".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/stream-adapter.js';
import { wireMessages } from '../../client/wire-history.js';
import type { AparteToolCallSegment } from '../../types/index.js';
import { Disk, conversation, openPage } from './pages-on-one-disk.js';

type Page = Awaited<ReturnType<typeof openPage>>;
const pages: Page[] = [];
afterEach(() => { for (const p of pages.splice(0)) p.close(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const call = (id: string, name: string) => ({ toolCallId: id, name, input: { to: id } });
/** `first`: a call to decide comes before the others. A server that pauses on `mail`, which the page runs, and on `pay`, which the person decides; then ends. */
function server(first = false) {
    const deferrals: unknown[] = [];
    const streamRunner = async (opts: AparteStreamRunOptions) => {
        const emit = opts.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (opts.deferral) {
            deferrals.push(structuredClone(opts.deferral));
            for (const [id, o] of Object.entries(opts.deferral.outcomes ?? {})) if (o.kind === 'result') emit({ type: 'tool-resolved', toolCallId: id, result: o.content });
            emit({ type: 'turn-start' });
            emit({ type: 'text-delta', delta: 'Done.' });
            emit({ type: 'text-flush' });
            emit({ type: 'run-done' });
        } else {
            if (first) { emit({ type: 'tool-start', ...call('c0', 'book') }); emit({ type: 'tool-awaiting-approval', ...call('c0', 'book') }); }
            emit({ type: 'tool-start', ...call('c1', 'mail') });
            emit({ type: 'tool-start', ...call('c2', 'pay') });
            emit({ type: 'tool-awaiting-approval', ...call('c2', 'pay') });
            emit({ type: 'run-suspended', ticket: 'T', pending: [...(first ? [{ ...call('c0', 'book'), reason: 'approval' }] : []), { ...call('c1', 'mail'), reason: 'external' }, { ...call('c2', 'pay'), reason: 'approval' }] });
        }
        return undefined;
    };
    return { deferrals, streamRunner };
}
async function open(disk: Disk, ran: string[], runs: ReturnType<typeof server>, mail: () => Promise<{ toolCallId: string; content: string }>): Promise<Page> {
    const p = await openPage(disk, {
        client: { streamRunner: runs.streamRunner as never },
        configure: (config) => config.registerTool({ name: 'mail', description: 'd', inputSchema: { type: 'object' } } as never, async (c: { id: string }) => { ran.push(c.id); return mail(); }),
    });
    pages.push(p);
    return p;
}
const sent = async () => ({ toolCallId: 'c1', content: 'sent to Marie' });
const panel = (p: Page) => p.chat.el.querySelector<HTMLElement>('.aparte-approval-panel');
const row = (disk: Disk): AparteToolCallSegment => disk.read('X').messages.flatMap((m) => m.segments ?? []).find((s) => s.id === 'tool-c1') as AparteToolCallSegment;
const read = (disk: Disk): string => JSON.stringify(wireMessages(disk.read('X').messages));

describe('a tool of the page, while the person is asked about another call of the step', () => {
    it('is on the disk as soon as it ends, and does not run again when the conversation is opened again', async () => {
        const disk = new Disk(conversation('X')), ran: string[] = [], runs = server();
        const first = await open(disk, ran, runs, sent);
        await first.chat.open('X');
        first.chat.type('go');
        await vi.waitFor(() => expect(panel(first)).not.toBeNull());
        await vi.waitFor(() => expect(JSON.stringify(row(disk))).toContain('sent to Marie'));
        for (const _again of [1, 2]) {
            pages.splice(0).forEach((p) => p.close());
            const next = await open(disk, ran, runs, sent);
            await next.chat.open('X');
            await vi.waitFor(() => expect(panel(next)).not.toBeNull());
        }
        expect(ran).toEqual(['c1']);
        panel(pages[0]!)!.querySelector<HTMLElement>('.aparte-approval-option--affirm')!.click();
        await vi.waitFor(() => expect(runs.deferrals).toEqual([{ token: 'T', outcomes: { c1: { kind: 'result', content: 'sent to Marie' }, c2: { kind: 'decision', approved: true } } }]));
        await vi.waitFor(() => expect(row(disk)).toMatchObject({ status: 'resolved', result: 'sent to Marie' }));
        expect(ran).toEqual(['c1']);
    });

    it.each([['the person stops', 'aparte-abort'], ['a new message is sent instead', null]])('%s: the model reads what it gave', async (_what, event) => {
        const disk = new Disk(conversation('X')), ran: string[] = [], runs = server();
        const p = await open(disk, ran, runs, sent);
        await p.chat.open('X');
        p.chat.type('go');
        await vi.waitFor(() => expect(panel(p)).not.toBeNull());
        if (event) window.dispatchEvent(new CustomEvent(event, { detail: { targetId: p.chat.el.id } }));
        else p.chat.fire('aparte-send', { content: 'never mind' });
        await vi.waitFor(() => expect(row(disk)).toMatchObject({ status: 'resolved', result: 'sent to Marie' }));
        expect(row(disk).deferred).toBeUndefined();
        expect(read(disk)).toContain('sent to Marie');
    });

    it('refused, the other call leaves what the tool gave as it is', async () => {
        const disk = new Disk(conversation('X')), ran: string[] = [], runs = server(true);
        const first = await open(disk, ran, runs, sent);
        await first.chat.open('X');
        first.chat.type('go');
        await vi.waitFor(() => expect(panel(first)).not.toBeNull());
        panel(first)!.querySelector<HTMLElement>('.aparte-approval-option--affirm')!.click();
        await vi.waitFor(() => expect(JSON.stringify(row(disk))).toContain('sent to Marie'));
        pages.splice(0).forEach((p) => p.close());
        // Opened again, the first question is asked again: this time it is no.
        const next = await open(disk, ran, runs, sent);
        await next.chat.open('X');
        await vi.waitFor(() => expect(panel(next)).not.toBeNull());
        panel(next)!.querySelector<HTMLElement>('.aparte-approval-option--deny')!.click();
        await vi.waitFor(() => expect(runs.deferrals).toHaveLength(1));
        expect(runs.deferrals[0]).toMatchObject({ outcomes: { c0: { approved: false }, c1: { kind: 'result', content: 'sent to Marie' }, c2: { approved: false, by: 'earlier-refusal' } } });
        expect(ran).toEqual(['c1']);
    });

    it('that does not listen to the Stop holds nobody: the chat is free at once, and the model reads that it may have acted', async () => {
        const disk = new Disk(conversation('X')), ran: string[] = [], runs = server();
        const p = await open(disk, ran, runs, () => new Promise(() => { /* an export that takes for ever */ }));
        await p.chat.open('X');
        p.chat.type('go');
        await vi.waitFor(() => expect(ran).toEqual(['c1']));
        expect(p.chat.composer.streaming).toBe(true);
        p.chat.composer.cancel();
        await vi.waitFor(() => expect(p.chat.composer.streaming).toBe(false));
        await vi.waitFor(() => expect(row(disk)?.status).toBe('aborted'));
        expect(read(disk)).toContain('it may have changed something');
        // The other one did not.
        expect(read(disk)).toContain('stopped before it ran');
    });
});
