/**
 * Titling an edited question takes its time, and no save waits for it.
 *
 * The save of the edit waited for the title provider, then wrote the messages as they stood before:
 * a reply saved meanwhile, or what another chat had written, went with it.
 */
import { expect, it } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import type { AparteConversation } from '../types.js';
import type { AparteMessage } from '../../types/index.js';

const asked = (content: string): AparteMessage => ({ id: 'q', role: 'user', content, timestamp: 1 });
const reply = (content: string): AparteMessage => ({ id: 'r', role: 'assistant', content, timestamp: 2 });

it('the messages are saved at once, and the title comes after, whatever order the titler answers in', async () => {
    let saved: AparteConversation | undefined;
    const answers: ((title: string) => void)[] = [];
    const manager = new AparteConversationManager(
        { loadAll: async () => [], save: async (c) => { saved = structuredClone(c); }, delete: async () => {} },
        { titleProvider: () => new Promise((resolve) => { answers.push(resolve); }) },
    );
    await manager.init();
    const { id } = await manager.createNew();
    const adding = manager.addMessage(id, asked('first draft'));
    await new Promise((r) => setTimeout(r));
    answers.shift()!('First');
    await adding;

    const edit = manager.updateMessages(id, [asked('second draft')]);
    await new Promise((r) => setTimeout(r));
    expect(saved!.messages[0]!.content, 'saved while the titler thinks').toBe('second draft');
    const end = manager.updateMessages(id, [asked('second draft'), reply('done')]);
    // The later one first, if both were asked.
    for (const answer of answers.reverse()) { answer('Second'); await new Promise((r) => setTimeout(r)); }
    await Promise.all([edit, end]);
    expect(saved!.messages.map((m) => m.content)).toEqual(['second draft', 'done']);
    expect(saved!.title).toBe('Second');
});
