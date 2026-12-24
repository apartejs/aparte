// @vitest-environment jsdom
/**
 * A question an app asks on a config of its own goes to the presenter of THAT config, before and after
 * a client answered in the chat; and what a presenter answers is read as it was meant.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { turnHarness } from '../../__tests__/turn-harness.js';
import type { AparteElicitationRequest } from '../../elicitation/types.js';
import { AparteConfig, aparteGlobalConfig } from '../aparte-config.js';
import { attachConfig } from '../config-context.js';

const settle = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A chat on `config`, whose presenter answers what `answer` says. */
function chat(config: AparteConfig, answer: (request: AparteElicitationRequest) => unknown) {
    const host = document.createElement('aparte-chat') as HTMLElement & { viewport: HTMLElement };
    document.body.append(host);
    host.querySelectorAll('aparte-elicitation').forEach((e) => e.remove());
    attachConfig(host, config);
    config.setElicitationPresenter((request) => Promise.resolve(answer(request)) as never, host);
    return host;
}
const ask = (config: AparteConfig, target: HTMLElement, more: Partial<AparteElicitationRequest> = {}): Promise<unknown> =>
    config.requestUserInput({ message: 'Which?', schema: { type: 'string' }, target, ...more }).catch((error: { reason?: string; message: string }) => error.reason ?? error.message);

describe('a question and its presenter', () => {
    it('asked on another config than the chat’s: that config’s presenter, once a reply ran there too', async () => {
        const config = new AparteConfig(), other = new AparteConfig();
        const host = chat(config, () => ({ action: 'accept', content: 'the chat’s' }));
        other.setElicitationPresenter(async () => ({ action: 'accept', content: 'mine' }));
        expect(await ask(other, host)).toEqual({ action: 'accept', content: 'mine' });
        const h = turnHarness({ config, target: host.viewport });
        await h.send('hi');
        expect(await ask(other, host)).toEqual({ action: 'accept', content: 'mine' });
        expect(await ask(config, host)).toEqual({ action: 'accept', content: 'the chat’s' });
        // One that has nobody of its own to ask with: the chat's.
        expect(await ask(new AparteConfig(), host)).toEqual({ action: 'accept', content: 'the chat’s' });
        h.dispose();
    });

    it('the page’s config is a chat’s own when it was given no other', async () => {
        const host = document.createElement('aparte-chat');
        document.body.append(host);
        host.querySelectorAll('aparte-elicitation').forEach((e) => e.remove());
        const off = aparteGlobalConfig.setElicitationPresenter(async () => ({ action: 'accept', content: 'page' }), host) as (() => void) | void;
        expect(await ask(aparteGlobalConfig, host)).toEqual({ action: 'accept', content: 'page' });
        off?.();
    });

    it('only an `accept` accepts, and a refusal keeps what the presenter said with it', async () => {
        const config = new AparteConfig();
        let given: unknown;
        const host = chat(config, () => given);
        given = { action: 'cancel' };
        expect(await ask(config, host)).toEqual({ action: 'decline' });
        given = undefined;
        expect(await ask(config, host)).toEqual({ action: 'decline' });
        given = { action: 'decline', why: 'late' };
        expect(await ask(config, host)).toEqual({ action: 'decline', why: 'late' });
    });

    it('its signal says that the question ended without an answer, and is silent after one', async () => {
        const config = new AparteConfig();
        const signals: AbortSignal[] = [];
        const host = chat(config, ({ signal }) => { signals.push(signal!); return signals.length === 1 ? { action: 'accept', content: 1 } : new Promise(() => {}); });
        const h = turnHarness({ config, target: host.viewport });
        await h.send('hi');
        await ask(config, host);
        await settle();
        expect(signals[0]!.aborted).toBe(false);
        const stop = new AbortController();
        const second = ask(config, host, { signal: stop.signal });
        await settle();
        stop.abort();
        expect(await second).toBe('aborted');
        expect(signals[1]!.aborted).toBe(true);
        h.dispose();
    });

    it('one that throws leaves nothing waiting behind it', async () => {
        const config = new AparteConfig();
        let broken = true;
        const host = chat(config, () => { if (broken) throw new Error('boom'); return { action: 'accept', content: 2 }; });
        const h = turnHarness({ config, target: host.viewport });
        await h.send('hi');
        expect(await ask(config, host)).toBe('boom');
        broken = false;
        expect(await ask(config, host)).toEqual({ action: 'accept', content: 2 });
        h.dispose();
    });
});
