/**
 * `setupA2ui`: a ```a2ui block in a reply is drawn by the APP's render, one surface at a time,
 * with what the spec defines handed to it — values read against the data model, a field written
 * back into it, children expanded, and the action message a button sends. A button does nothing
 * unless the app says what an action does (`onAction`).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { setupA2ui, type A2uiActionMessage, type A2uiRenderContext, type SetupA2uiOptions } from '../setup.js';
import type { A2uiSurface } from '../surface.js';

const stops: Array<() => void> = [];
afterEach(() => {
    while (stops.length) stops.pop()!();
    aparteGlobalConfig.reset();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const BLOCK = [
    { version: '1.0', createSurface: { surfaceId: 'order', components: [
        { id: 'root', component: 'Card', child: 'body' },
        { id: 'body', component: 'Column', children: ['title', 'email', 'send', 'open'] },
        { id: 'title', component: 'Text', text: { '@path': '/title' } },
        { id: 'email', component: 'TextField', label: 'Email', value: { '@path': '/form/email' } },
        { id: 'send', component: 'Button', child: 'send-label', action: { event: {
            name: 'submit_order', userMessage: { '@path': '/title' },
            context: { email: { '@path': '/form/email' }, item: 'boot-42' },
        } } },
        { id: 'send-label', component: 'Text', text: 'Send' },
        { id: 'open', component: 'Button', child: 'send-label', action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com' } } } },
    ], dataModel: { title: 'Your order', form: { email: '' } } } },
].map((m) => JSON.stringify(m)).join('\n');

async function draw(source: string, open = false): Promise<HTMLElement> {
    const markup = aparteGlobalConfig.getCodeLanguageRenderer('a2ui')!.render({ language: 'a2ui', source, open } as never) as string;
    const host = document.createElement('div');
    host.innerHTML = markup;
    document.body.append(host);
    await flush();
    return host;
}

/** A render that remembers what it was given, and draws the title as text. */
function recording(extra: Partial<SetupA2uiOptions> = {}) {
    const seen: Array<{ surface: A2uiSurface; ctx: A2uiRenderContext }> = [];
    stops.push(setupA2ui({
        render: (surface, ctx) => {
            seen.push({ surface, ctx });
            const p = document.createElement('p');
            p.className = 'drawn';
            p.textContent = String(ctx.value(surface.components.get('title')!['text']));
            return p;
        },
        ...extra,
    }));
    return seen;
}

describe('a ```a2ui block', () => {
    it('is drawn by the app\'s render, with values read against the data model', async () => {
        const seen = recording();
        const host = await draw(BLOCK);
        expect(host.querySelector('.drawn')?.textContent).toBe('Your order');
        expect(seen).toHaveLength(1);
        expect(seen[0]!.surface.id).toBe('order');
        const body = seen[0]!.surface.components.get('body')!;
        expect(seen[0]!.ctx.children(body).map((c) => c.component.id)).toEqual(['title', 'email', 'send', 'open']);
    });

    it('takes markup from the render as well as an element', async () => {
        stops.push(setupA2ui({ render: (surface) => `<p class="drawn">${surface.id}</p>` }));
        const host = await draw(BLOCK);
        expect(host.querySelector('.drawn')?.textContent).toBe('order');
    });

    it('shows its source when it holds no surface to draw, or when the render throws', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        recording();
        const unreadable = await draw('{ "not": "a2ui"');
        expect(unreadable.querySelector('code')?.textContent).toBe('{ "not": "a2ui"');
        const rootless = await draw(JSON.stringify({ version: '1.0', createSurface: { surfaceId: 'x', components: [{ id: 'a', component: 'Text', text: 'hi' }] } }));
        expect(rootless.querySelector('.drawn')).toBeNull();
        expect(rootless.querySelector('code')).not.toBeNull();

        stops.pop()!();
        stops.push(setupA2ui({ render: () => { throw new Error('boom'); } }));
        const thrown = await draw(BLOCK);
        expect(thrown.querySelector('code')?.textContent).toBe(BLOCK);
    });

    it('shows the source of a block the model wrote wrong, and the page gets no error', async () => {
        recording();
        const wrong = JSON.stringify({ version: '1.0', createSurface: { surfaceId: 'x', components: { root: { component: 'Text', text: 'hi' } } } });
        const host = await draw(wrong);
        expect(host.querySelector('.drawn')).toBeNull();
        expect(host.querySelector('code')?.textContent).toBe(wrong);
    });

    it('waits quietly while the block is still arriving', async () => {
        recording();
        const host = await draw(BLOCK.slice(0, 40), true);
        expect(host.querySelector('.drawn')).toBeNull();
        expect(host.querySelector('code')).toBeNull();
    });

    it('is shown as code again once stopped', () => {
        const stop = setupA2ui({ render: () => '' });
        expect(aparteGlobalConfig.getCodeLanguageRenderer('a2ui')).toBeDefined();
        stop();
        expect(aparteGlobalConfig.getCodeLanguageRenderer('a2ui')).toBeUndefined();
    });
});

describe('actions', () => {
    it('a button does nothing without onAction: the render is given no act', async () => {
        const seen = recording();
        await draw(BLOCK);
        expect(seen[0]!.ctx.act).toBeUndefined();
    });

    it('sends the spec\'s action message, its context read after what the person typed', async () => {
        const sent: Array<{ message: A2uiActionMessage; surface: A2uiSurface; element: HTMLElement }> = [];
        const seen = recording({ onAction: (message, { surface, element }) => sent.push({ message, surface, element }) });
        const host = await draw(BLOCK);
        const { surface, ctx } = seen[0]!;
        ctx.write(surface.components.get('email')!['value'], 'jane@example.com');
        ctx.act!(surface.components.get('send')!);
        expect(sent).toHaveLength(1);
        expect(sent[0]!.surface).toBe(surface);
        // The block's own element, so the app sends into the chat the block is in.
        expect(sent[0]!.element).toBe(host.querySelector('aparte-a2ui-surface'));
        expect(sent[0]!.message).toEqual({
            version: '1.0',
            action: {
                name: 'submit_order',
                surfaceId: 'order',
                sourceComponentId: 'send',
                timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/),
                context: { email: 'jane@example.com', item: 'boot-42' },
                userMessage: 'Your order',
            },
        });
    });

    it('an action with no context sends an empty one, and a local function call sends nothing', async () => {
        const sent: A2uiActionMessage[] = [];
        const seen = recording({ onAction: (message) => sent.push(message) });
        await draw(BLOCK);
        const { surface, ctx } = seen[0]!;
        ctx.act!(surface.components.get('open')!);
        ctx.act!({ id: 'bare', component: 'Button', action: { event: { name: 'ping' } } });
        expect(sent).toHaveLength(1);
        expect(sent[0]!.action).toMatchObject({ name: 'ping', sourceComponentId: 'bare', context: {} });
        expect(sent[0]!.action).not.toHaveProperty('userMessage');
    });
});
