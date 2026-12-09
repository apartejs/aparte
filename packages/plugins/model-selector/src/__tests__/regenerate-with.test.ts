// @vitest-environment jsdom
/**
 * `setupRegenerateWith()`: a "Regenerate with…" action on the AI's replies, offered only where
 * Regenerate is, that opens a menu of the models `<aparte-model-selector>` lists. Choosing one
 * sends `aparte-retry` with its ids; `AparteClient` runs the new reply on it.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { aparteGlobalConfig, APARTE_DEFAULT_LOCALE, type AparteAIProvider, type AparteRetryEventDetail } from '@aparte/core';
import { setupRegenerateWith } from '../regenerate-with.js';

function provider(id: string, models: string[]): AparteAIProvider {
    return {
        id,
        getMetadata: () => ({ id, name: `Provider ${id}` }),
        getModels: () => models.map((m) => ({ id: m, name: m.toUpperCase() })),
    } as unknown as AparteAIProvider;
}

let stop: (() => void) | null = null;
afterEach(() => {
    stop?.();
    stop = null;
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

function mount(): { chat: HTMLElement; reply: HTMLElement; question: HTMLElement } {
    const chat = document.createElement('div');
    chat.setAttribute('data-aparte-chat', '');
    chat.id = 'chat-a';
    document.body.appendChild(chat);
    const bubble = (role: string, id: string, content: string): HTMLElement => {
        const el = document.createElement('aparte-chat-bubble') as HTMLElement & { setContent(c: string): void };
        el.setAttribute('data-role', role);
        el.setAttribute('message-id', id);
        chat.appendChild(el);
        el.setContent(content);
        return el;
    };
    return { chat, question: bubble('user', 'u1', 'Hello'), reply: bubble('assistant', 'a1', 'Hi there') };
}

const action = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('[data-action="custom:regenerate-with"]');
const menu = () => document.querySelector<HTMLElement>('[role="menu"].aparte-regenerate-menu');
const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.aparte-regenerate-menu [role="menuitem"]'));

/** The two providers, Regenerate on, the plugin set up, and a reply with a question above it. */
async function ready() {
    await import('@aparte/core');
    aparteGlobalConfig.registerAIProvider(provider('openai', ['gpt-a', 'gpt-b']));
    aparteGlobalConfig.registerAIProvider(provider('anthropic', ['claude-a']));
    aparteGlobalConfig.setBubbleActions({ retry: true });
    stop = setupRegenerateWith();
    return mount();
}

describe('the Regenerate with… action', () => {
    it('is offered on the AI\'s replies where Regenerate is, and not on the person\'s messages', async () => {
        const { reply, question } = await ready();
        expect(action(reply)?.getAttribute('aria-label')).toBe('Regenerate with…');
        expect(action(question)).toBeNull();
    });

    it('follows Regenerate: absent while it is off, there once it is on', async () => {
        await import('@aparte/core');
        aparteGlobalConfig.registerAIProvider(provider('openai', ['gpt-a']));
        stop = setupRegenerateWith();
        const { reply } = mount();
        expect(action(reply)).toBeNull();
        aparteGlobalConfig.setBubbleActions({ retry: true });
        expect(action(reply)).not.toBeNull();
        aparteGlobalConfig.setBubbleActions({ retry: false });
        expect(action(reply)).toBeNull();
    });

    it('speaks the chat\'s language', async () => {
        const { reply } = await ready();
        aparteGlobalConfig.setLocale({ ...APARTE_DEFAULT_LOCALE, tag: 'fr-FR' });
        expect(action(reply)?.getAttribute('aria-label')).toBe('Régénérer avec…');
    });

    it('is disabled while a reply is being written', async () => {
        const { reply } = await ready();
        (reply as HTMLElement & { setTranscriptBusy(b: boolean): void }).setTranscriptBusy(true);
        expect(action(reply)!.disabled).toBe(true);
    });
});

describe('the menu', () => {
    it('lists the models the selector lists, grouped by provider, with the filters applied', async () => {
        const { reply } = await ready();
        aparteGlobalConfig.setModelConfig({ modelFilters: { openai: ['gpt-b'] } });
        action(reply)!.click();
        await vi.waitFor(() => expect(items().length).toBeGreaterThan(0));
        expect(Array.from(menu()!.querySelectorAll('.aparte-menu__label')).map((l) => l.textContent)).toEqual(['Provider openai', 'Provider anthropic']);
        expect(items().map((i) => i.textContent)).toEqual(['GPT-B', 'CLAUDE-A']);
        expect(menu()!.getAttribute('aria-label')).toBe('Regenerate with…');
    });

    it('sends aparte-retry for the reply with the model chosen, and closes', async () => {
        const { chat, reply } = await ready();
        const sent: AparteRetryEventDetail[] = [];
        chat.addEventListener('aparte-retry', (e) => sent.push((e as CustomEvent<AparteRetryEventDetail>).detail));
        action(reply)!.click();
        await vi.waitFor(() => expect(items()).toHaveLength(3));
        items()[2]!.click();
        expect(sent).toEqual([{ messageId: 'a1', targetId: 'chat-a', providerId: 'anthropic', modelId: 'claude-a' }]);
        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(action(reply));
    });

    it('moves with the arrow keys and closes on Escape, taking the key', async () => {
        const { reply } = await ready();
        action(reply)!.click();
        await vi.waitFor(() => expect(items()).toHaveLength(3));
        expect(document.activeElement).toBe(items()[0]);
        const press = (key: string) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(event);
            return event;
        };
        press('ArrowDown');
        expect(document.activeElement).toBe(items()[1]);
        press('ArrowUp');
        press('ArrowUp');
        expect(document.activeElement, 'wraps to the last').toBe(items()[2]);
        const escape = press('Escape');
        expect(escape.defaultPrevented).toBe(true);
        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(action(reply));
    });

    it('closes on Escape while the models are still coming', async () => {
        await import('@aparte/core');
        let answer: (models: { id: string; name: string }[]) => void = () => undefined;
        aparteGlobalConfig.registerAIProvider({
            id: 'slow', getMetadata: () => ({ id: 'slow', name: 'Slow' }), getModels: () => [],
            fetchModels: () => new Promise((resolve) => { answer = resolve; }),
        } as unknown as AparteAIProvider);
        aparteGlobalConfig.setBubbleActions({ retry: true });
        stop = setupRegenerateWith();
        const { reply } = mount();
        action(reply)!.click();
        expect(menu()?.getAttribute('aria-busy')).toBe('true');
        expect(menu()!.querySelector('[role="status"]')?.textContent).toBe('Loading models…');
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(action(reply));
        answer([{ id: 'late', name: 'Late' }]);
    });

    it('closes on a press outside it', async () => {
        const { reply } = await ready();
        action(reply)!.click();
        await vi.waitFor(() => expect(menu()).not.toBeNull());
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu()).toBeNull();
    });

    it('says so when there is no model to choose', async () => {
        await import('@aparte/core');
        aparteGlobalConfig.setBubbleActions({ retry: true });
        stop = setupRegenerateWith();
        const { reply } = mount();
        action(reply)!.click();
        await vi.waitFor(() => expect(menu()?.textContent).toContain('No model to choose'));
    });
});

describe('setupRegenerateWith()', () => {
    it('takes everything back when stopped', async () => {
        const { reply } = await ready();
        action(reply)!.click();
        await vi.waitFor(() => expect(menu()).not.toBeNull());
        stop!();
        stop = null;
        expect(menu()).toBeNull();
        expect(action(reply)).toBeNull();
        expect(aparteGlobalConfig.getActions('bubble').map((a) => a.id)).not.toContain('regenerate-with');
    });
});
