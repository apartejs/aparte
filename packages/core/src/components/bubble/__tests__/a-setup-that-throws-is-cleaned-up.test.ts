// @vitest-environment jsdom
/** A segment whose `setup` throws (a framework mount) leaves nothing open behind it: what the setup had begun is cleaned up. */
import { afterEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig, registerSegmentRenderer } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

it('what a setup opened before it threw is closed when the message goes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let open = 0;
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    document.body.append(host);
    const config = new AparteConfig();
    registerSegmentRenderer({ type: 'live', render: () => document.createElement('div'), setup: () => { open += 1; throw new Error('a shape it no longer reads'); }, cleanup: () => { open -= 1; } } as never, config);
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    v.setMessages([{ id: 'a', role: 'assistant', content: '', timestamp: 1, status: 'completed', segments: [{ id: 's', type: 'live', content: 'x' }] } as unknown as AparteMessage]);
    v.clearAll();
    await tick();
    expect(open).toBe(0);
});
