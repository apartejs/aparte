// @vitest-environment jsdom
/** A card a framework mounts stays mounted when its message is handed again: what the bubble says beside it follows all the same. */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import { defineMountedToolRenderer } from '../../../index.js';
import type { AparteMessage } from '../../../types/models.js';
import { call, chat, differs, words } from '../../viewport/__tests__/drawn-from-nothing.js';

afterEach(() => { document.body.innerHTML = ''; });
const page = (message: Partial<AparteMessage>) => {
    const c = chat([], (config) => {
        config.registerToolRenderer('card', defineMountedToolRenderer((host, view) => {
            const draw = (v: { status: string }): void => { host.textContent = `card ${v.status}`; };
            draw(view);
            return { update: draw, destroy: () => { host.textContent = ''; } };
        }));
        config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '', continueRequest: () => null } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    });
    c.v.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 1, status: 'streaming', ...message } as AparteMessage);
    return c;
};
const dots = (el: HTMLElement): boolean => el.querySelector<HTMLElement>('.aparte-waiting')!.hidden === false;

it.each(['card', 'pay'])('the call (%s) is answered, the reply goes on: the dots come back', async (name) => {
    const c = page({});
    c.v.addSegment('r', call('c', 'awaiting-approval', {}, name) as never);
    expect(dots(c.bubble('r'))).toBe(false);
    // What a spent pause, or an app, does: the same parts, whole, in their new state.
    c.v.updateMessage('r', { segments: [call('c', 'resolved', { result: 'ok' }, name) as never] });
    expect(dots(c.bubble('r'))).toBe(true);
    expect(await differs(c.v, c.config)).toEqual([]);
});
it.each(['card', 'pay'])('a card (%s) beside a part that settles: Continue follows', async (name) => {
    const c = page({ status: 'error', segments: [call('c', 'pending', {}, name), { id: 'e', type: 'error', content: 'boom' }] as never });
    c.v.updateMessage('r', { segments: [call('c', 'resolved', { result: 'ok' }, name), { id: 'e', type: 'error', content: 'boom' }] as never });
    expect(await differs(c.v, c.config)).toEqual([]);
});
void words;
