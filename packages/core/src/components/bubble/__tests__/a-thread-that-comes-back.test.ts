// @vitest-environment jsdom
/**
 * A chat moved in its page, or put aside and taken back: its avatars are there, and it reads what changed meanwhile (a language, in
 * the settings behind another tab).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import { AparteConfig, attachConfig } from '../../../index.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';

afterEach(() => { document.body.innerHTML = ''; });
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function chat(tune: (c: AparteConfig) => void) {
    const host = document.createElement('div');
    host.setAttribute('data-aparte-chat', '');
    document.body.append(host);
    const config = new AparteConfig();
    config.setBubbleActions({ copy: true, retry: true, edit: true });
    tune(config);
    attachConfig(host, config);
    const v = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.append(v);
    v.setMessages([
        { id: 'u', role: 'user', content: 'q', timestamp: 1 },
        { id: 'a', role: 'assistant', content: '', timestamp: 2, status: 'completed', interrupted: 'page', segments: [{ id: 's', type: 'text', content: 'words' }, { id: 'tool-c', type: 'tool_call', status: 'resolved', toolCall: { id: 'c', name: 'search', input: { a: 1 } }, result: 'ok' }] },
    ] as AparteMessage[]);
    return { host, v, config };
}
const names = (v: Element): string[] => [...v.querySelectorAll('.aparte-name')].map((n) => n.textContent!);
const labels = (v: Element): (string | null)[] => [...v.querySelectorAll('.aparte-message')].map((n) => n.getAttribute('aria-label'));

it('words being edited stay in their field when the chat is moved, and the message is not drawn beside them', async () => {
    const { host, v } = chat(() => {});
    const bubble = v.querySelector('[message-id="u"]') as HTMLElement & { startEdit(): boolean };
    expect(bubble.startEdit()).toBe(true);
    const field = (): { getValue(): string; setValue(text: string): void } => bubble.querySelector('aparte-composer-input') as never;
    field().setValue('q, and more');
    const other = document.createElement('section');
    document.body.append(other);
    other.append(host);
    await tick();
    expect({ field: field().getValue(), message: bubble.querySelector<HTMLElement>('.aparte-content')!.style.display }).toEqual({ field: 'q, and more', message: 'none' });
});

describe('avatars a component draws (setAvatarProvider, with a cleanup)', () => {
    const live = (c: AparteConfig): void => c.setAvatarProvider({ render: (role, el) => { el.innerHTML = `<i>${role}</i>`; return () => { el.innerHTML = ''; }; } });
    const avatars = (v: Element): string[] => [...v.querySelectorAll('.aparte-avatar')].map((n) => n.textContent!);
    it('the chat is moved in its page', async () => {
        const { host, v } = chat(live);
        expect(avatars(v)).toEqual(['user', 'assistant']);
        const other = document.createElement('section');
        document.body.append(other);
        other.append(host);
        await tick();
        expect(avatars(v)).toEqual(['user', 'assistant']);
    });
    it('put aside, and taken back', async () => {
        const { host, v } = chat(live);
        host.remove();
        await tick();
        document.body.append(host);
        await tick();
        expect(avatars(v)).toEqual(['user', 'assistant']);
    });
});

it('nothing changed meanwhile: a long thread that comes back is not read again', async () => {
    const { host, v, config } = chat(() => {});
    const reads = vi.spyOn(config, 'getLocale');
    v.querySelectorAll('aparte-chat-bubble').forEach((b) => { (b as HTMLElement).setAttribute('data-seen', ''); });
    host.remove();
    await tick();
    reads.mockClear();
    document.body.append(host);
    await tick();
    const same = reads.mock.calls.length;
    host.remove();
    await tick();
    config.setLocale({ ...config.getLocale(), roleNameUser: 'Vous' } as never);
    reads.mockClear();
    document.body.append(host);
    await tick();
    expect(names(v)).toEqual(['Vous', 'Assistant']);
    expect(same).toBeLessThan(reads.mock.calls.length / 2);
});

describe('the language is changed while the chat is put aside', () => {
    const fr = { tag: 'fr', roleNameUser: 'Vous', roleNameAssistant: 'Assistant (fr)', yourMessage: 'Votre message', assistantResponse: 'Réponse', toolDone: 'Terminé', copy: 'Copier' };
    it('what the thread says is in the new one', async () => {
        const { host, v, config } = chat(() => {});
        expect(names(v)).toEqual(['You', 'Assistant']);
        host.remove();
        await tick();
        config.setLocale(fr as never);
        document.body.append(host);
        await tick();
        expect({ names: names(v), labels: labels(v) }).toEqual({ names: ['Vous', 'Assistant (fr)'], labels: ['Votre message', 'Réponse'] });
    });
    it('the same, changed while it shows (what the docs promise)', async () => {
        const { v, config } = chat(() => {});
        config.setLocale(fr as never);
        await tick();
        expect({ names: names(v), labels: labels(v) }).toEqual({ names: ['Vous', 'Assistant (fr)'], labels: ['Votre message', 'Réponse'] });
    });
});
