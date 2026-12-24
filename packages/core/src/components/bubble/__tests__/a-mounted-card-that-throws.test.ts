// @vitest-environment jsdom
/**
 * A card a framework mounts (`defineMountedToolRenderer`, what every wrapper's tool card goes through) draws nothing until it is
 * mounted. One whose mount throws is shown as text, its tool's name.
 */
import { afterEach, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig, defineMountedToolRenderer } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

function chat(tune: (c: AparteConfig) => void) {
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    document.body.append(host);
    const config = new AparteConfig();
    tune(config);
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    return v;
}
const call = (status: string) => ({ id: 'tool-c', type: 'tool_call' as const, status, toolCall: { id: 'c', name: 'get_weather', input: {} }, result: status === 'resolved' ? 'old shape' : undefined });
const stored = (status: string): AparteMessage => ({ id: 'a', role: 'assistant', content: '', timestamp: 1, status: 'completed', segments: [call(status) as never] });
const mounted = defineMountedToolRenderer((host, view) => {
    const draw = (v: typeof view): void => { if (v.status === 'resolved') throw new Error('a shape it no longer reads'); host.textContent = `card ${v.status}`; };
    draw(view);
    return { update: draw, destroy: () => { host.textContent = ''; } };
});

it('stored, its mount throws: its tool’s name stands for it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const v = chat((c) => c.registerToolRenderer('get_weather', mounted));
    v.setMessages([stored('resolved')]);
    expect(v.querySelector('.aparte-segments')!.textContent).toContain('get_weather');
});
it('during the reply, its update throws: its tool’s name stands for it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const v = chat((c) => c.registerToolRenderer('get_weather', mounted));
    v.appendMessage({ id: 'a', role: 'assistant', content: '', timestamp: 1, status: 'streaming' });
    v.addSegment('a', call('pending') as never);
    expect(v.querySelector('.aparte-segments')!.textContent).toContain('card pending');
    v.updateSegment('a', 'tool-c', { status: 'resolved', result: 'x' } as never);
    expect(v.querySelector('.aparte-segments')!.textContent).toContain('get_weather');
});
