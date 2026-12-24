/** @vitest-environment jsdom */
/**
 * What may run without a question is decided for one conversation. A person who opens another and
 * allows everything there has allowed nothing in the one they left.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachSession } from '../../../client/attach-session.js';
import { sessionOf } from '../../../client/session-of.js';
import { chatPage, closePages } from '../../../client/__tests__/chat-page.js';
import { createChatSession } from '../../../session/create-chat-session.js';
import type { AparteApprovalPolicy } from '../../../types/tools.js';
import { settle } from '../saved-pages.js';

type Mode = 'ask' | 'auto';
/** An app's own switch, as the JSDoc of `AparteApprovalPolicy` writes it. */
let mode: Mode;
const ruleOf = (get: () => Mode): AparteApprovalPolicy => () => ({ verdict: get() === 'auto' ? 'allow' : 'ask' });
const switched = (): AparteApprovalPolicy => Object.assign(ruleOf(() => mode), {
    leave() {
        const then = mode;
        return { rule: ruleOf(() => then), back: () => { mode = then; } };
    },
});
beforeEach(() => { mode = 'ask'; });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

/** A page whose conversation A is being answered under `mode`. */
async function answering(policy = switched()) {
    const page = await chatPage();
    page.config.setApprovalPolicy(policy);
    const reply = await page.send('work');
    reply.say('on it ');
    await settle();
    return { page, reply, a: page.controller.activeId! };
}

describe('the approval rule of a conversation out of sight', () => {
    it.each([['ask', 'auto', 0], ['auto', 'ask', 1]] as const)('left under `%s`, `%s` chosen elsewhere: its own holds', async (here, there, runs) => {
        mode = here;
        const { page, reply, a } = await answering();
        await page.controller.setConversationId(null);
        mode = there;
        reply.tool('c1');
        reply.end();
        await settle(30);
        expect(page.ran).toHaveLength(runs);
        if (!runs) expect(page.disk.call(a, 'c1')?.status).toBe('awaiting-approval');
    });

    it('so does what waited behind the reply, and starts out of sight', async () => {
        const { page, reply } = await answering();
        page.config.setQueueWhileStreaming(true);
        const composer = page.chat.querySelector('aparte-composer') as HTMLElement & { setValue(value: string): void; queue(): void };
        composer.setValue('and then this');
        composer.queue();
        await page.controller.setConversationId(null);
        mode = 'auto';
        reply.end();
        await vi.waitFor(() => expect(page.replies).toHaveLength(2));
        page.replies[1]!.tool('c2');
        page.replies[1]!.end();
        await settle(30);
        expect(page.ran).toEqual([]);
    });

    it('open again before its end, the switch goes back to it; what was chosen there stays with the other', async () => {
        const { page, reply, a } = await answering();
        await page.controller.setConversationId(null);
        mode = 'auto';
        const other = await page.send('elsewhere');
        await page.controller.setConversationId(a);
        expect(mode).toBe('ask');
        // Both at once: each under its own.
        reply.tool('c1');
        reply.end();
        other.tool('c9');
        other.end();
        await vi.waitFor(() => expect(page.ran).toEqual(['c9']));
        expect(sessionOf(page.chat)!.getSnapshot().waiting).toHaveLength(1);
    });

    it('open again once it is over, the switch stays where the person put it', async () => {
        const { page, reply, a } = await answering();
        await page.controller.setConversationId(null);
        mode = 'auto';
        reply.end();
        await settle(30);
        await page.controller.setConversationId(a);
        expect(mode).toBe('auto');
        const next = await page.send('go on');
        next.tool('c3');
        next.end();
        await vi.waitFor(() => expect(page.ran).toEqual(['c3']));
    });

    it('on screen, a switch holds from the next tool on', async () => {
        const { page, reply } = await answering();
        mode = 'auto';
        reply.tool('c1');
        reply.end();
        await vi.waitFor(() => expect(page.ran).toEqual(['c1']));
    });

    it('an app that registers another policy at each switch has nothing to write', async () => {
        const { page, reply } = await answering(() => ({ verdict: 'ask' }));
        await page.controller.setConversationId(null);
        page.config.setApprovalPolicy(() => ({ verdict: 'allow' }));
        reply.tool('c1');
        reply.end();
        await settle(30);
        expect(page.ran).toEqual([]);
    });

    it('a session of the app’s is ruled the same way, once the chat shows another', async () => {
        const page = await chatPage({ kept: false });
        page.config.setApprovalPolicy(switched());
        const session = createChatSession({ config: page.config });
        attachSession(page.chat, session);
        void session.send('work');
        await vi.waitFor(() => expect(page.replies).toHaveLength(1));
        attachSession(page.chat, createChatSession({ config: page.config }));
        mode = 'auto';
        page.replies[0]!.tool('c1');
        page.replies[0]!.end();
        await settle(30);
        expect(page.ran).toEqual([]);
        // Shown again: its question is there, and so is its mode.
        attachSession(page.chat, session);
        expect(mode).toBe('ask');
        expect(session.getSnapshot().waiting.map((w) => w.id)).toEqual(['c1']);
        await session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(page.ran).toEqual(['c1']));
    });
});
