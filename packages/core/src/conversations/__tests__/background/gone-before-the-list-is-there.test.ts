// @vitest-environment jsdom
/**
 * The chat goes while the conversation of its first question is not even in the manager: the list is on its way, and
 * `createNew()` waits for it. What was said is saved all the same, and only once it can be.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configFor, type Reply } from '../../../client/__tests__/chat-page.js';
import { AparteClient } from '../../../client/aparte-client.js';
import { AparteConversationManager } from '../../conversation-manager.js';
import { Disk, saved } from '../saved-pages.js';
import { appOn, closeApps, settle } from './app.js';

let client: AparteClient | null = null;
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); client?.stop(); vi.restoreAllMocks(); });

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
    return { disk, config, manager, replies, list: async () => { answer(); await loading; await settle(40); } };
}
const mine = (disk: Disk): string => [...disk.rows.keys()].find((id) => id !== 'old')!;

it('the chat goes in the middle of its first reply: the question and what came are on the disk', async () => {
    const { disk, config, replies, list } = opening();
    const chat = appOn(config);
    (await chat.send(replies, 'hello')).say('half');
    await settle(10);
    chat.hide();
    await settle(10);
    await list();
    expect(disk.said(mine(disk))).toEqual(['hello', 'half']);
});

it('the same, hidden and shown again before the list is there', async () => {
    const { disk, config, replies, list } = opening();
    const chat = appOn(config);
    (await chat.send(replies, 'hello')).say('half');
    await settle(10);
    chat.hide();
    await settle(5);
    chat.show();
    await settle(5);
    await list();
    expect(disk.said(mine(disk))).toEqual(['hello', 'half']);
});
