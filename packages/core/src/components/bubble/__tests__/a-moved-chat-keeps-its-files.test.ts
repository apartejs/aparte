// @vitest-environment jsdom
/**
 * A chat moved in its page (full screen and back) has its files drawn already, and an app's own may hold something (a player at its
 * place, a field): they stay the same elements.
 */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; });
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function chat(tune: (c: AparteConfig) => void = () => {}) {
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    document.body.append(host);
    const config = new AparteConfig();
    tune(config);
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    v.setMessages([{ id: 'u', role: 'user', content: 'q', timestamp: 1, attachments: [{ id: 'f', name: 'a.mp3', type: 'audio/mpeg', url: 'https://a.example/a.mp3' }] }] as AparteMessage[]);
    return { host, v };
}
async function move(host: HTMLElement): Promise<void> {
    const other = document.createElement('section');
    document.body.append(other);
    other.append(host);
    await tick();
}

it('files the app draws itself: the same elements after the move', async () => {
    let drawn = 0;
    const { host, v } = chat((c) => c.setAttachmentRenderer(() => { drawn += 1; const el = document.createElement('audio'); el.dataset['at'] = '0'; return el; }));
    const player = v.querySelector('audio')!;
    player.dataset['at'] = '42';
    expect(drawn).toBe(1);
    await move(host);
    expect({ drawn, at: v.querySelector('audio')!.dataset['at'], same: v.querySelector('audio') === player }).toEqual({ drawn: 1, at: '42', same: true });
});
it('files core draws: the same elements after the move', async () => {
    const { host, v } = chat();
    const tile = v.querySelector('.aparte-thumb')!;
    await move(host);
    expect(v.querySelector('.aparte-thumb') === tile).toBe(true);
});
