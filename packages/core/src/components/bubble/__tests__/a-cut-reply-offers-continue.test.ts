// @vitest-environment jsdom
/**
 * The note under a reply cut off offers Continue — where the provider that wrote the reply
 * says it can carry one on (`continueRequest`), and nowhere else: a button nothing can honour
 * is not drawn (decision #8). Pressed, it sends `aparte-continue`; it waits, as Regenerate
 * does, while a reply is being written or the AI is off.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-chat-bubble.js';
import '../../viewport/aparte-chat-viewport.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import type { AparteMessage, AparteContinueEventDetail, AparteSegment } from '../../../types/index.js';

type ViewportEl = HTMLElement & {
    setMessages(m: AparteMessage[]): void;
    updateMessage(id: string, u: Partial<AparteMessage>): void;
};

const provider = (id: string, continues: boolean) => ({
    id,
    getMetadata: () => ({ id, name: id }),
    getModels: () => [],
    ...(continues ? { continueRequest: () => null } : {}),
});

const question: AparteMessage = { id: 'u1', role: 'user', content: 'Tell me a story', timestamp: 1 };
// As a streamed reply is: its words in segments.
const cut = (extra: Partial<AparteMessage> = {}): AparteMessage => ({
    id: 'a1', role: 'assistant', content: 'Once upon a', timestamp: 2, status: 'completed',
    finishReason: 'length', model: { providerId: 'writes', modelId: 'm' },
    segments: [{ id: 's1', type: 'text', content: 'Once upon a' } as AparteSegment], ...extra,
});

function mount(messages: AparteMessage[]): ViewportEl {
    const viewport = document.createElement('aparte-chat-viewport') as ViewportEl;
    viewport.id = 'chat';
    document.body.appendChild(viewport);
    viewport.setMessages(messages);
    return viewport;
}
const continueButton = (root: ParentNode = document) =>
    root.querySelector<HTMLButtonElement>('aparte-chat-bubble[message-id="a1"] .aparte-finish-note [data-action="continue"] button');

afterEach(() => {
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
});

describe('Continue under a reply cut off', () => {
    it('is offered when the reply\'s provider can carry it on, and sends aparte-continue', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        const viewport = mount([question, cut()]);
        const button = continueButton();
        expect(button?.textContent).toBe('Continue');
        const sent: AparteContinueEventDetail[] = [];
        viewport.addEventListener('aparte-continue', (e) => sent.push((e as CustomEvent<AparteContinueEventDetail>).detail));
        button!.click();
        expect(sent).toEqual([expect.objectContaining({ messageId: 'a1' })]);
    });

    it('is offered under a reply the page closed on', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        mount([question, cut({ finishReason: undefined, interrupted: 'page' })]);
        expect(continueButton()).not.toBeNull();
    });

    it('is not offered where the provider cannot: the note stays, alone', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', false) as never);
        mount([question, cut()]);
        expect(document.querySelector('.aparte-finish-note')?.textContent).toBe("Cut off at the model’s length limit.");
        expect(continueButton()).toBeNull();
    });

    it('is not offered under a reply that called a tool, nor one cut before it wrote a word: the client would refuse both', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        mount([question, cut({ segments: [
            { id: 's0', type: 'tool_call', toolName: 'search', toolCallId: 'c1', status: 'complete', input: {} } as unknown as AparteSegment,
            { id: 's1', type: 'text', content: 'Once upon a' } as AparteSegment,
        ] })]);
        expect(document.querySelector('.aparte-finish-note')).not.toBeNull();
        expect(continueButton()).toBeNull();
        document.body.innerHTML = '';
        mount([question, cut({ content: '', segments: [{ id: 's0', type: 'thinking', content: 'Let me think' } as AparteSegment] })]);
        expect(document.querySelector('.aparte-finish-note')).not.toBeNull();
        expect(continueButton()).toBeNull();
    });

    it('is not offered under a reply that ended', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        mount([question, cut({ finishReason: 'stop' })]);
        expect(continueButton()).toBeNull();
    });

    it('asks the default provider for a reply that does not say which wrote it', () => {
        aparteGlobalConfig.registerAIProvider(provider('main', true) as never);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'main', defaultModel: 'm' });
        mount([question, cut({ model: undefined })]);
        expect(continueButton()).not.toBeNull();
    });

    it('comes when the provider is registered after the reply is drawn, and when the reply learns its model', () => {
        mount([question, cut()]);
        expect(continueButton()).toBeNull();
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        expect(continueButton()).not.toBeNull();

        document.body.innerHTML = '';
        aparteGlobalConfig.reset();
        aparteGlobalConfig.registerAIProvider(provider('other', false) as never);
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        aparteGlobalConfig.setModelConfig({ defaultProvider: 'other', defaultModel: 'm' });
        const viewport = mount([question, cut({ model: undefined })]);
        expect(continueButton()).toBeNull();
        viewport.updateMessage('a1', { model: { providerId: 'writes', modelId: 'm' } });
        expect(continueButton()).not.toBeNull();
    });

    it('waits while a reply is being written, and while the AI is off', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        mount([question, cut()]);
        const bubble = document.querySelector('aparte-chat-bubble[message-id="a1"]') as HTMLElement & { setTranscriptBusy(b: boolean): void };
        bubble.setTranscriptBusy(true);
        expect(continueButton()!.disabled).toBe(true);
        bubble.setTranscriptBusy(false);
        expect(continueButton()!.disabled).toBe(false);
        aparteGlobalConfig.setAutoReply(false);
        expect(continueButton()!.disabled).toBe(true);
    });

    it('speaks the chat\'s language', () => {
        aparteGlobalConfig.registerAIProvider(provider('writes', true) as never);
        aparteGlobalConfig.extendLocale({ continueReply: 'Continuer' });
        mount([question, cut()]);
        expect(continueButton()?.textContent).toBe('Continuer');
    });
});
