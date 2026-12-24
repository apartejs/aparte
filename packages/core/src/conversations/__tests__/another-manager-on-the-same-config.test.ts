// @vitest-environment jsdom
/**
 * Plain HTML: the person changes account, or the list is read again, and the app registers another manager on the config of its
 * chat. The conversation on the screen stays there, and what is said in it is kept where it came from.
 */
import { afterEach, expect, it } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, saved, settle } from './saved-pages.js';

afterEach(closePages);

it.each([['at rest', false], ['during a reply', true]] as const)('another manager is registered %s: the conversation goes on in its own', async (_when, writing) => {
    const mine = new Disk(), theirs = new Disk();
    mine.rows.set('a', saved('a', 'start a'));
    const p = await chatPage({ disk: mine });
    await p.controller.setConversationId('a');
    await settle();
    const change = async (): Promise<void> => {
        const manager = new AparteConversationManager(theirs.adapter() as never);
        await manager.init();
        p.config.setConversationManager(manager);
        await settle();
    };
    if (!writing) await change();
    const reply = await p.send('and then?');
    reply.say('Th');
    await settle();
    if (writing) await change();
    reply.say('en.');
    reply.end();
    await settle(60);
    expect({ shown: p.shown(), mine: mine.said('a'), theirs: theirs.rows.size }).toEqual({ shown: ['start a', 'and then?', 'Then.'], mine: ['start a', 'and then?', 'Then.'], theirs: 0 });
});

it('the person signs out, and the app takes its manager off the config: what is asked of the chat next is answered', async () => {
    const mine = new Disk();
    mine.rows.set('a', saved('a', 'start a'));
    const p = await chatPage({ disk: mine });
    await p.controller.setConversationId('a');
    await settle();
    p.config.setConversationManager(null as never);
    await expect(p.controller.setConversationId(null)).resolves.toBeUndefined();
    const reply = await p.send('with nobody signed in');
    reply.say('Hello.');
    reply.end();
    await settle(40);
    expect({ shown: p.shown(), mine: mine.said('a') }).toEqual({ shown: ['with nobody signed in', 'Hello.'], mine: ['start a'] });
});
