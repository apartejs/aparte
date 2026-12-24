// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestUserInput } from '../../../index.js';
import { closePages, page, tick, until } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const pay = (ran: string[]) => (c: any) => c.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object' }, needsApproval: true }, async (call: any) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });

describe('C. a question in the background waits for the person', () => {
    it('an approval: the row says so, no panel opens elsewhere, and it is there on return', async () => {
        const ran: string[] = [];
        const p = await page({ tools: pay(ran) });
        p.send('buy'); await until(() => expect(p.replies).toHaveLength(1)); await tick();
        const id = p.controller.activeId!;
        await p.open(null);
        await p.replies[0]!.call('c1', 'pay', { eur: 3 }); void p.replies[0]!.end();
        await until(() => expect(p.status(id)).toBe('waiting'));
        await tick(30);
        expect(p.panel()).toBe(''); expect(p.composer().panelActive).toBe(false); expect(ran).toEqual([]);
        // On the disk while it waits: a closed tab asks again (lot 5, task 4).
        expect(p.saved(id)).toEqual(['u:buy', 'a:<pay:awaiting-approval>!page']);
        await p.open(id);
        await until(() => expect(p.panel()).toContain('pay'));
        expect(p.status(id)).toBe('waiting');
        p.press('Approve');
        await until(() => expect(p.replies).toHaveLength(2)); expect(ran).toEqual(['c1']);
        expect(p.status(id)).toBe('running');
        await p.replies[1]!.text('Paid.'); await p.replies[1]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:buy', 'a:<pay:resolved>|Paid.']));
    });

    it('asked, then left: the panel goes, the question stays, and comes back once', async () => {
        const ran: string[] = [];
        const p = await page({ tools: pay(ran) });
        p.send('buy'); await until(() => expect(p.replies).toHaveLength(1)); await tick();
        const id = p.controller.activeId!;
        await p.replies[0]!.call('c1', 'pay'); void p.replies[0]!.end();
        await until(() => expect(p.panel()).toContain('pay'));
        await p.open(null); await tick(20);
        expect(p.panel()).toBe(''); expect(p.status(id)).toBe('waiting'); expect(p.replies[0]!.cut).toBe(false);
        // The chat on screen asks its own meanwhile, and its answer is its own.
        p.send('other'); await until(() => expect(p.replies).toHaveLength(2)); await tick(); const other = p.controller.activeId!;
        await p.replies[1]!.call('d1', 'pay'); void p.replies[1]!.end();
        await until(() => expect(p.panel()).toContain('pay')); p.press('Approve');
        await until(() => expect(ran).toEqual(['d1']));
        await until(() => expect(p.replies).toHaveLength(3)); await p.replies[2]!.text('ok'); await p.replies[2]!.end();
        await p.open(id); await until(() => expect(p.panel()).toContain('pay'));
        p.press('Reject'); await until(() => expect(p.replies).toHaveLength(4));
        expect(ran).toEqual(['d1']);
        await p.replies[3]!.text('No.'); await p.replies[3]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:buy', 'a:<pay:rejected>|No.']));
        expect(p.saved(other)).toEqual(['u:other', 'a:<pay:resolved>|ok']);
    });

    it.each([['asked while hidden', 0], ['the tool began on screen and asks once hidden', 40]])('a tool\'s own question (%s) stays in its conversation', async (_l, wait) => {
        const got: unknown[] = [];
        const p = await page({ tools: (c) => c.registerTool({ name: 'ask', description: 'x', inputSchema: { type: 'object' } } as never, async (call, signal, ctx) => {
            if (wait) await tick(wait);
            const answer = await requestUserInput({ message: 'Which colour?', target: ctx!.target, signal });
            got.push(answer.action === 'accept' ? answer.content : answer.action);
            return { toolCallId: call.id, content: 'ok' };
        }) });
        p.send('paint'); await until(() => expect(p.replies).toHaveLength(1)); await tick(); const id = p.controller.activeId!;
        if (!wait) await p.open(null);
        await p.replies[0]!.call('c1', 'ask'); void p.replies[0]!.end(); await tick(5);
        if (wait) await p.open(null);
        await until(() => expect(p.status(id)).toBe('waiting')); await tick(20);
        expect(p.panel()).toBe(''); expect(got).toEqual([]);
        await p.open(id); await until(() => expect(p.panel()).toContain('Which colour?'));
        const field = p.el.querySelector<HTMLInputElement>('[data-aparte-panel] input')!; field.value = 'red'; field.dispatchEvent(new Event('input', { bubbles: true })); p.composer().submit();
        await until(() => expect(got).toEqual(['red']));
    });

    it.each([['left while it waits', true], ['paused once hidden', false]])('a server\'s loop that pauses (%s): the question comes back, the resume says its conversation', async (_l, first) => {
        const runs: any[] = [];
        const streamRunner = async (o: any) => {
            runs.push(o); o.emitter({ type: 'run-start' }); if (!first && runs.length === 1) await tick(60);
            if (runs.length === 1) {
                o.emitter({ type: 'tool-start', toolCallId: 'c1', name: 'del', input: {} }); o.emitter({ type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'del', input: {} });
                o.emitter({ type: 'run-suspended', pending: [{ toolCallId: 'c1', name: 'del', input: {}, reason: 'approval' }], ticket: 'T' }); return undefined;
            }
            for (const e of [{ type: 'tool-approved', toolCallId: 'c1' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'ok' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) o.emitter(e);
            return undefined;
        };
        const p = await page({ client: { streamRunner } });
        p.send('del'); await until(() => expect(runs).toHaveLength(1)); await tick(); const id = p.controller.activeId!;
        if (first) await until(() => expect(p.panel()).toContain('del'));
        await p.open(null); expect(p.panel()).toBe('');
        await until(() => expect(p.status(id)).toBe('waiting')); await tick(30);
        await until(() => expect(p.disk.get(id).messages.at(-1).segments[0]).toMatchObject({ status: 'awaiting-approval', deferred: { ticket: 'T' } }));
        await p.open(id); await until(() => expect(p.panel()).toContain('del')); expect(p.el.querySelectorAll('[data-aparte-panel]')).toHaveLength(1);
        expect(runs).toHaveLength(1); p.press('Approve');
        await until(() => expect(p.saved(id)).toEqual(['u:del', 'a:<del:resolved>|Done.'])); expect(runs[1]).toMatchObject({ conversationId: id, deferral: { token: 'T' } }); expect(runs).toHaveLength(2);
    });

    it('where nobody can ever be asked, it stops with its warning, hidden or not', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const p = await page({ tools: pay([]), elicitation: false });
        p.config.setElicitationPresenter(null);
        p.send('buy'); await until(() => expect(p.replies).toHaveLength(1)); await tick(); const id = p.controller.activeId!;
        await p.open(null); await p.replies[0]!.call('c1', 'pay'); void p.replies[0]!.end();
        await until(() => expect(warn.mock.calls.flat().join(' ')).toContain('nobody can be asked'));
        await until(() => expect(p.status(id)).not.toBe('waiting'));
    });
});
