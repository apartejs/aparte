/**
 * A rule may offer, beside yes and no, a yes that covers more than the call. The rule that offered it
 * is told which one was taken; the tool never is.
 *
 * @vitest-environment node
 */
import { runSubAgent } from '@aparte/engine';
import { expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteWaitingAnswer, AparteWaitingApproval } from '../../types/session.js';
import type { AparteApprovalRuling } from '../../types/tools.js';
import { chat, says, settle } from './a-chat-in-node.js';

const use = { type: 'tool_use', id: 'c1', name: 'run', input: { cmd: 'ls' } } as AparteStreamEvent;
const SCOPES = [{ id: 'here', label: 'Here' }, { id: 'always', label: () => 'Always', description: 'ls' }] as const;

/** A call ruled by `ruling`, asked, and answered with `answer`. */
async function answered(ruling: AparteApprovalRuling, answer: AparteWaitingAnswer) {
    const config = new AparteLogicConfig(), ran: unknown[] = [];
    config.registerTool({ name: 'run', description: 'x', inputSchema: { type: 'object' } }, async (call) => { ran.push(call.input); return { toolCallId: call.id, content: 'ok' }; });
    config.setApprovalPolicy(() => ruling);
    const { session } = chat([[use], [says('Done.')]], {}, config);
    session.subscribe(() => { /* somebody reads the list */ });
    const sent = session.send('go');
    await vi.waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
    const asked = session.getSnapshot().waiting[0] as AparteWaitingApproval;
    await session.answer('c1', answer);
    await sent;
    return { asked, ran };
}

it('what waits says which wider yes there is; the one taken is told to the rule, never to the tool', async () => {
    const granted = vi.fn();
    const { asked, ran } = await answered({ verdict: 'ask', scopes: SCOPES, granted }, { action: 'accept', scope: 'always' });
    expect(asked.scopes).toBe(SCOPES);
    expect(granted.mock.calls).toEqual([['always']]);
    expect(ran).toEqual([{ cmd: 'ls' }]);
});

it('a yes that changes the call covers that call alone: what was offered was for the call as asked', async () => {
    const granted = vi.fn();
    const { ran } = await answered({ verdict: 'ask', scopes: SCOPES, granted }, { action: 'accept', scope: 'always', content: { cmd: 'ls --dry-run' } });
    expect([granted.mock.calls, ran]).toEqual([[], [{ cmd: 'ls --dry-run' }]]);
});

it.each<[string, AparteWaitingAnswer, number]>([
    ['a plain yes', { action: 'accept' }, 1],
    ['a scope nobody offered', { action: 'accept', scope: 'everything' }, 1],
    ['a no', { action: 'decline' }, 0],
])('%s takes none', async (_what, answer, runs) => {
    const granted = vi.fn();
    const { ran } = await answered({ verdict: 'ask', scopes: SCOPES, granted }, answer);
    expect([granted.mock.calls, ran.length]).toEqual([[], runs]);
});

it('a rule that offers none leaves nothing on the list', async () => {
    const { asked } = await answered({ verdict: 'ask', scopes: [] }, { action: 'accept' });
    expect('scopes' in asked).toBe(false);
});

it.each<[string, () => void | Promise<void>]>([
    ['throws', () => { throw new Error('full disk'); }],
    ['fails later', async () => { throw new Error('full disk'); }],
])('a rule that %s when told costs the call nothing', async (_what, granted) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
    const { ran } = await answered({ verdict: 'ask', scopes: SCOPES, granted }, { action: 'accept', scope: 'here' });
    expect(ran).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
});

it('two sub-agents side by side ask the same thing: the yes given to the first answers the second', async () => {
    const config = new AparteLogicConfig(), allowed = new Set<string>(), ran: unknown[] = [];
    const rule = vi.fn((call: { name: string }): AparteApprovalRuling => (call.name === 'spawn' || allowed.has(call.name) ? { verdict: 'allow' }
        : { verdict: 'ask', scopes: [{ id: 'here', label: 'Here' }], granted: () => { allowed.add(call.name); } }));
    config.setApprovalPolicy(rule);
    config.registerTool({ name: 'write', description: 'x', inputSchema: { type: 'object' } }, async (call) => { ran.push(call.input); return { toolCallId: call.id, content: 'ok' }; });
    config.registerTool({ name: 'spawn', description: 'x', inputSchema: { type: 'object' }, parallel: true }, async (call, signal, context) => {
        const name = String(call.input['who']);
        let step = 0;
        const { text } = await runSubAgent(context!.run!, {
            name, request: { messages: [{ role: 'user', content: name }], modelId: 'm' } as never,
            transportCall: (async () => new ReadableStream({
                start(out) {
                    out.enqueue(step++ === 0 ? { type: 'tool_use', id: `w-${name}`, name: 'write', input: { by: name } } : says('Done.'));
                    out.enqueue({ type: 'done' });
                    out.close();
                },
            })) as never,
        }, signal);
        return { toolCallId: call.id, content: text };
    });
    const spawn = (id: string, who: string) => ({ type: 'tool_use', id, name: 'spawn', input: { who } }) as AparteStreamEvent;
    const { session } = chat([[spawn('s1', 'one'), spawn('s2', 'two')], [says('Done.')]], {}, config);
    session.subscribe(() => { /* somebody reads the list */ });
    const sent = session.send('go');
    await vi.waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
    await settle(20);
    await session.answer(session.getSnapshot().waiting[0]!.id, { action: 'accept', scope: 'here' });
    await sent;
    expect(ran).toEqual([{ by: 'one' }, { by: 'two' }]);
    // Ruled again only because a yes was given meanwhile.
    expect(rule.mock.calls.filter(([call]) => call.name === 'write')).toHaveLength(3);
});
