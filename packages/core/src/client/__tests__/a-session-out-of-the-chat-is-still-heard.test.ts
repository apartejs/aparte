// @vitest-environment jsdom
/** A session of the app, taken out of the chat while it works, may ask for an approval: the app is told, and answers. */
import { afterEach, expect, it } from 'vitest';
import '../../index.js';
import { attachSession, createChatSession, type AparteElicitationPending } from '../../index.js';
import { attachConfig } from '../../config/config-context.js';
import { configFor, type Reply } from './chat-page.js';

const settle = (ms = 40): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
afterEach(() => { document.body.innerHTML = ''; });

function world() {
    const replies: Reply[] = [], ran: string[] = [], inbox: AparteElicitationPending[] = [];
    const config = configFor([], replies, ran);
    const chat = document.createElement('aparte-chat');
    chat.id = 's';
    document.body.append(chat);
    attachConfig(chat, config);
    config.observeElicitations((pending) => {
        inbox.push(pending);
        void pending.settled.then(() => { inbox.splice(inbox.indexOf(pending), 1); });
    });
    const show = async (session: ReturnType<typeof createChatSession>): Promise<void> => { attachSession(chat as never, session); await settle(); };
    return { replies, ran, inbox, chat, show, one: createChatSession({ config }), two: createChatSession({ config }) };
}

it('asked once it is out: told, and a yes from there runs the call', async () => {
    const w = world();
    await w.show(w.one);
    void w.one.send({ content: 'buy' });
    await settle();
    await w.show(w.two);
    w.replies[0]!.tool('c1');
    w.replies[0]!.end();
    await settle(60);
    expect([w.one.getSnapshot().waiting.length, w.inbox.length]).toEqual([1, 1]);
    w.inbox[0]!.respond({ action: 'accept', content: { option: 'allow' } });
    await settle();
    expect(w.ran).toEqual(['c1']);
});

it('asked in the chat, taken out, put back: waiting once each time, and gone with the session', async () => {
    const w = world();
    await w.show(w.one);
    void w.one.send({ content: 'buy' });
    await settle();
    w.replies[0]!.tool('c1');
    w.replies[0]!.end();
    await settle(60);
    expect(w.inbox).toHaveLength(1);
    await w.show(w.two);
    expect([w.one.getSnapshot().waiting.length, w.inbox.length]).toEqual([1, 1]);
    await w.show(w.one);
    expect([w.inbox.length, Boolean(w.chat.querySelector('.aparte-approval-panel'))]).toEqual([1, true]);
    w.one.dispose();
    await settle();
    expect(w.inbox).toEqual([]);
});
