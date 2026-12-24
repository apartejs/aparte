// @vitest-environment jsdom
/** A conversation named (a link) while the manager still reads its list. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configFor, type Reply } from '../../../client/__tests__/chat-page.js';
import { AparteClient } from '../../../client/aparte-client.js';
import { AparteConversationManager } from '../../conversation-manager.js';
import { Disk, saved } from '../saved-pages.js';
import { appOn, closeApps, settle } from './app.js';

let client: AparteClient | null = null;
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); client?.stop(); vi.restoreAllMocks(); });
/** A page whose list is on its way until `list()` is called. */
function opening() {
    const disk = new Disk();
    disk.rows.set('old', saved('old', 'start old'));
    const adapter = disk.adapter() as any;
    let answer!: () => void;
    const wait = new Promise<void>((r) => { answer = r; });
    const { loadMeta } = adapter;
    adapter.loadMeta = async () => { await wait; return loadMeta(); };
    const manager = new AparteConversationManager(adapter);
    const replies: Reply[] = [];
    const config = configFor([], replies);
    config.setConversationManager(manager);
    client = new AparteClient({ config });
    client.start();
    const loading = manager.init();
    return { disk, config, replies, list: async () => { answer(); await loading; await settle(20); } };
}

it('of a link to a conversation that is gone, a question sent meanwhile keeps its reply, on the screen and on the disk', async () => {
    const { disk, config, replies, list } = opening();
    const chat = appOn(config, 'gone');
    const reply = await chat.send(replies, 'hello');
    reply.say('begun, ');
    await list();
    reply.say('ended');
    reply.end();
    await settle(30);
    expect(chat.shown()).toEqual(['hello', 'begun, ended']);
    expect(disk.said(chat.host.getConversationId()!)).toEqual(['hello', 'begun, ended']);
});

it('the app names the conversation that question creates, before the list is there: the link does not open over it', async () => {
    const { config, replies, list } = opening();
    const chat = appOn(config, 'old');
    const reply = await chat.send(replies, 'hello');
    reply.say('begun');
    // A prop bound to the manager's `activeId`, which names it at once.
    const mine = config.getConversationManager()!.activeId!;
    chat.name(mine);
    await list();
    expect(chat.host.getConversationId()).toBe(mine);
    expect(chat.shown()).toEqual(['hello', 'begun']);
});

it('another chat of the page, empty, speaks before the list is there: the link still opens', async () => {
    const { config, list } = opening();
    const chat = appOn(config, 'old');
    appOn(config);
    await settle();
    await list();
    expect(chat.shown()).toEqual(['start old']);
});
