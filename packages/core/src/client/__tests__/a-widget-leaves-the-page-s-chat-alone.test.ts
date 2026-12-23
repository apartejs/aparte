// @vitest-environment jsdom
/**
 * A widget with its own config beside the page's chat: each chat is answered once, by its own
 * client. The widget's client used to answer the page's chat too, so its model read the message;
 * and a widget that brought its own copy of core (a CDN script beside an app) was answered by the
 * page's client as well, since each copy kept its own list of who answers what.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../components/viewport/aparte-chat-viewport.js';
import '../../components/bubble/aparte-chat-bubble.js';
import '../../components/chat/aparte-chat.js';
import type { AparteClientOptions } from '../aparte-client.js';

/** One copy of core, as a bundle brings it. */
async function copyOfCore() {
    const { AparteClient } = await import('../aparte-client.js');
    const { AparteConfig, aparteGlobalConfig } = await import('../../config/aparte-config.js');
    const { attachConfig } = await import('../../config/config-context.js');
    return { AparteClient, AparteConfig, aparteGlobalConfig, attachConfig };
}
type Core = Awaited<ReturnType<typeof copyOfCore>>;

let calls: string[] = [];
const stops: Array<() => void> = [];

beforeEach(() => { vi.resetModules(); calls = []; document.body.innerHTML = ''; });
afterEach(async () => {
    stops.splice(0).forEach((stop) => stop());
    (await copyOfCore()).aparteGlobalConfig.reset();
    document.body.innerHTML = '';
});

/** A model that says it was asked, and by default answers with nothing. */
const model = (id: string, chat: () => unknown = () => ''): never => ({
    id, getMetadata: () => ({ id, name: id }), getModels: () => [{ id: 'm', name: 'M' }],
    chat: async () => { calls.push(id); return chat(); },
}) as never;

type Chat = HTMLElement & { viewport: HTMLElement & { getMessages(): { id: string; role: string }[] } };

function chat(id: string): Chat {
    const host = document.createElement('aparte-chat') as Chat;
    if (id) host.id = id;
    document.body.append(host);
    return host;
}

function start(core: Core, options: AparteClientOptions): InstanceType<Core['AparteClient']> {
    const client = new core.AparteClient({ autoRegister: false, ...options });
    client.start();
    stops.push(() => client.stop());
    return client;
}

function startPage(core: Core, options: AparteClientOptions = {}, answer?: () => unknown) {
    core.aparteGlobalConfig.registerAIProvider(model('page-model', answer));
    core.aparteGlobalConfig.setModelConfig({ defaultProvider: 'page-model', defaultModel: 'm' });
    return start(core, options);
}

function widgetConfig(core: Core, answer?: () => unknown) {
    const config = new core.AparteConfig();
    config.registerAIProvider(model('widget-model', answer));
    config.setModelConfig({ defaultProvider: 'widget-model', defaultModel: 'm' });
    return config;
}

async function send(from: HTMLElement): Promise<string[]> {
    calls = [];
    // As the composer sends it: a chat with no id is not named.
    from.dispatchEvent(new CustomEvent('aparte-send', {
        bubbles: true, composed: true, detail: { content: 'hello', timestamp: 1, ...(from.id ? { targetId: from.id } : {}) },
    }));
    // Long enough for a second client that was going to answer.
    await new Promise((resolve) => setTimeout(resolve, 5));
    return calls;
}

describe.each([1, 2])('with %i copies of core on the page', (copies) => {
    describe.each([true, false])('the page started first: %s', (pageFirst) => {
        it.each([true, false])('each chat is answered once, by its own client (scoped: %s)', async (scoped) => {
            const forPage = await copyOfCore();
            if (copies === 2) vi.resetModules();
            const forWidget = await copyOfCore();
            expect(forWidget.AparteClient === forPage.AparteClient).toBe(copies === 1);

            const page = chat('page');
            const widget = chat('widget');
            const config = widgetConfig(forWidget);
            forWidget.attachConfig(widget, config);
            const starts = [
                () => startPage(forPage),
                () => start(forWidget, { config, ...(scoped ? { scopeToTargetId: 'widget' } : {}) }),
            ];
            for (const go of pageFirst ? starts : starts.reverse()) go();

            expect(await send(page)).toEqual(['page-model']);
            expect(await send(widget)).toEqual(['widget-model']);
        });
    });
});

it('a chat of the page written without an id is answered once too', async () => {
    const core = await copyOfCore();
    startPage(core);
    const page = chat('');
    const widget = chat('widget');
    const config = widgetConfig(core);
    core.attachConfig(widget, config);
    start(core, { config });
    expect(await send(page)).toEqual(['page-model']);
    expect(await send(widget)).toEqual(['widget-model']);
});

it('of two chats written without an id, the one that asked shows the reply', async () => {
    const core = await copyOfCore();
    startPage(core);
    const [first, second] = [chat(''), chat('')];
    expect(await send(second)).toEqual(['page-model']);
    expect(first.viewport.getMessages()).toEqual([]);
    expect(second.viewport.getMessages().map((m) => m.role)).toEqual(['user', 'assistant']);
    // Asked again from one of its bubbles, too.
    const reply = second.viewport.getMessages()[1]!;
    second.viewport.dispatchEvent(new CustomEvent('aparte-retry', { bubbles: true, composed: true, detail: { messageId: reply.id } }));
    await vi.waitFor(() => expect(second.viewport.getMessages()[1]!.id).not.toBe(reply.id));
    expect(first.viewport.getMessages()).toEqual([]);
});

describe('what a client with its own config still answers', () => {
    it('is a chat nobody claims, when it is alone on the page', async () => {
        const core = await copyOfCore();
        start(core, { config: widgetConfig(core) });
        expect(await send(chat('plain'))).toEqual(['widget-model']);
    });

    it('is that chat again, once the client of the page has stopped', async () => {
        const core = await copyOfCore();
        const page = startPage(core);
        start(core, { config: widgetConfig(core) });
        const plain = chat('plain');
        expect(await send(plain)).toEqual(['page-model']);
        page.stop();
        expect(await send(plain)).toEqual(['widget-model']);
    });

    it('is a chat the client of the page is not scoped to', async () => {
        const core = await copyOfCore();
        startPage(core, { scopeToTargetId: 'left' });
        start(core, { config: widgetConfig(core) });
        expect(await send(chat('left'))).toEqual(['page-model']);
        expect(await send(chat('right'))).toEqual(['widget-model']);
    });
});

it.each([['page', 'widget'], ['widget', 'page']])('a stop that names no chat stops both, the %s being first on the page', async (first, second) => {
    const core = await copyOfCore();
    const endless = () => new ReadableStream({ start: (out) => { out.enqueue({ type: 'text', delta: 'a' }); } });
    startPage(core, {}, endless);
    const chats = { [first]: chat(first), [second]: chat(second) };
    const page = chats['page']!, widget = chats['widget']!;
    const config = widgetConfig(core, endless);
    core.attachConfig(widget, config);
    start(core, { config });
    const cut: string[] = [];
    const onCut = (e: Event): void => { cut.push((e as CustomEvent<{ targetId?: string }>).detail.targetId ?? '?'); };
    window.addEventListener('aparte-message-aborted', onCut);
    stops.push(() => window.removeEventListener('aparte-message-aborted', onCut));
    await send(page);
    await send(widget);
    window.dispatchEvent(new CustomEvent('aparte-abort', { detail: {} }));
    await vi.waitFor(() => expect([...cut].sort()).toEqual(['page', 'widget']));
});
