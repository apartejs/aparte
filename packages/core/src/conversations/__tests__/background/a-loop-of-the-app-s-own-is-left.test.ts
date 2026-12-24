// @vitest-environment jsdom
/** An app's own loop (a WebSocket, a timer): it ends its reply as soon as it hears `aparte-abort`. Left during the reply: kept as cut. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asked, closePages, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each((['at once', 'a moment later', 'at once, no status'] as const).flatMap((ends) => (['another conversation', 'a new chat', 'archived', 'the chat goes'] as const).map((how) => [ends, how] as const)))('it ends %s; %s: the reply says that it was cut', async (ends, how) => {
    const p = await page();
    const other = await asked(p, 'zero');
    await p.open(null);
    const id = await asked(p, 'one');
    // The app's own loop: no client answers it.
    p.client.stop();
    const say = (name: string): void => { p.el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { messageId: 'own', role: 'assistant' } })); };
    const v = p.viewport;
    let over = false;
    const end = (): void => { if (over) return; over = true; if (ends !== 'at once, no status') v.updateMessage('own', { status: 'completed' }); say('aparte-message-aborted'); };
    const onAbort = (): void => { if (ends === 'a moment later') void Promise.resolve().then(end); else end(); };
    window.addEventListener('aparte-abort', onAbort);
    p.send('two');
    await tick(5);
    say('aparte-message-start');
    v.appendMessage({ id: 'own', role: 'assistant', content: '', timestamp: 5, status: 'streaming' });
    v.updateMessage('own', { content: 'half of it', status: 'streaming' });
    await tick(10);
    if (how === 'another conversation') await p.open(other);
    if (how === 'a new chat') await p.open(null);
    if (how === 'archived') await p.manager.archive(id);
    if (how === 'the chat goes') { p.unbind(); p.el.remove(); }
    await tick(30);
    window.removeEventListener('aparte-abort', onAbort);
    expect(p.saved(id).at(-1)).toBe('a:half of it!page');
});
