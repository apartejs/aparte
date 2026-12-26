// @vitest-environment jsdom
/**
 * React, Svelte and Angular take a chat's elements out of the page before they let go of its config. The
 * panel, told of the change, registered itself on the page's: a question asked there went to a chat that had
 * left, on no screen, and its promise never settled.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, aparteGlobalConfig } from '../../../config/aparte-config.js';
import { attachConfig, detachConfig } from '../../../config/config-context.js';
import { holdChat } from '../../../utils/held-chats.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const chat = (id: string, config?: AparteConfig): HTMLElement => {
    const el = document.createElement('aparte-chat');
    el.id = id;
    document.body.append(el);
    if (config) attachConfig(el, config);
    return el;
};
const ask = (config: AparteConfig, signal: AbortSignal) => config.requestUserInput({ message: 'Which town?', schema: { type: 'string' }, signal } as never).catch(() => 'nobody asked');

it('a chat with its own config left: the question of the page is asked in the chat that is there', async () => {
    const [here, own] = [chat('here'), new AparteConfig()];
    const gone = chat('gone', own);
    gone.remove();
    detachConfig(gone);
    const end = new AbortController();
    const answer = ask(aparteGlobalConfig, end.signal);
    await vi.waitFor(() => expect(here.textContent).toContain('Which town?'));
    end.abort();
    await answer;
});

it('put back, it is asked again, under the config it has then', async () => {
    const own = new AparteConfig();
    const kept = chat('kept', own);
    kept.remove();
    detachConfig(kept);
    document.body.append(kept);
    const end = new AbortController();
    const answer = ask(aparteGlobalConfig, end.signal);
    await vi.waitFor(() => expect(kept.textContent).toContain('Which town?'));
    end.abort();
    await answer;
});

it('a question of a chat that left is not put to another chat of the page', async () => {
    const [here, gone] = [chat('here'), chat('gone')];
    gone.remove();
    vi.spyOn(console, 'warn').mockImplementation(() => { /* nobody to ask: said once */ });
    await expect(aparteGlobalConfig.requestUserInput({ message: 'Which town?', schema: { type: 'string' }, target: gone } as never)).rejects.toMatchObject({ reason: 'no-presenter' });
    expect(here.textContent).not.toContain('Which town?');
});

it('a chat put aside is asked its own questions, and not the page’s', async () => {
    const [here, aside] = [chat('here'), chat('aside')];
    const letGo = holdChat(aside);
    aside.remove();
    const end = new AbortController();
    const page = ask(aparteGlobalConfig, end.signal);
    await vi.waitFor(() => expect(here.textContent).toContain('Which town?'));
    expect(aside.textContent).not.toContain('Which town?');
    end.abort();
    await page;
    const own = aparteGlobalConfig.requestUserInput({ message: 'Which street?', schema: { type: 'string' }, target: aside } as never).catch((e: { reason: string }) => e.reason);
    await vi.waitFor(() => expect(aside.textContent).toContain('Which street?'));
    expect(here.textContent).not.toContain('Which street?');
    letGo();
    expect(await own).toBe('aborted');
});

it('a presenter of the app’s own, which belongs to no chat, is asked for one that left', async () => {
    const [own, asked] = [new AparteConfig(), vi.fn(async () => ({ action: 'accept' as const, content: 'Lille' }))];
    const gone = chat('gone', own);
    own.setElicitationPresenter(asked as never);
    gone.remove();
    expect(await own.requestUserInput({ message: 'Which town?', schema: { type: 'string' }, target: gone } as never)).toMatchObject({ content: 'Lille' });
    expect(asked).toHaveBeenCalledTimes(1);
});
