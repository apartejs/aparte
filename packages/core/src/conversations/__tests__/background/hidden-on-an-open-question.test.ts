// @vitest-environment jsdom
/**
 * A wrapper's chat hidden on an open question. Shown again, it is asked there; shown on another conversation, it is still on
 * the disk.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sessionOf } from '../../../index.js';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it.each([['shown again', undefined, 0], ['shown on another conversation', 'b', 0], ['shown again before the store has created it', undefined, 1]] as const)('hidden on an open question, then %s', async (_what, to, slow) => {
    const w = await workspace(false, 'b');
    const chat = appOn(w.config);
    const el = chat.composer.parentElement as HTMLElement;
    el.append(document.createElement('aparte-elicitation'));
    const landed = slow ? w.hold() : () => {};
    const reply = await chat.send(w.replies, 'buy');
    reply.say('I pay. ');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(sessionOf(el)!.getSnapshot().waiting).toHaveLength(1));
    await settle(20);
    const id = chat.host.getConversationId()!;
    chat.hide();
    await settle(10);
    chat.show();
    if (to) chat.name(to);
    await settle(20);
    const here = sessionOf(el)?.getSnapshot().waiting.length ?? 0;
    landed();
    await settle(40);
    const disk = w.disk.call(id, 'c1')?.status;
    expect({ here, disk, shown: chat.shown()[0] }).toEqual({ here: to ? 0 : 1, disk: 'awaiting-approval', shown: to ? 'start b' : 'buy' });
});
