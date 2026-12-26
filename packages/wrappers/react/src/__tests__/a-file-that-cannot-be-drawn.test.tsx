// @vitest-environment jsdom
/**
 * What costs one message in a plain page costs one message under React, with what is drawn outside a segment: a file the app's own
 * renderer no longer reads, a file with no type.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { AparteConfig, registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const wait = (ms = 30): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

const list = (attachment: object): AparteMessage[] => [
    { id: 'u1', role: 'user', content: 'one', timestamp: 1, attachments: [attachment as never] },
    { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [{ id: 's', type: 'text', content: 'the answer' }] },
    { id: 'u2', role: 'user', content: 'two', timestamp: 3 },
    { id: 'a2', role: 'assistant', content: '', timestamp: 4, status: 'completed', segments: [{ id: 's2', type: 'text', content: 'the last' }] },
];

describe('a stored message whose file cannot be drawn', () => {
    const cases: [string, object, (c: AparteConfig) => void][] = [
        ['its file came back without a type', { id: 'f', name: 'a.png', url: 'https://a.example/a.png' }, () => {}],
        ['the app draws its files, and throws on this one', { id: 'f', name: 'old', type: 'image/png', url: 'https://a.example/a.png' },
            (c) => c.setAttachmentRenderer((a) => { if (a.name === 'old') throw new Error('a shape it no longer reads'); return `<b>${a.name}</b>`; })],
    ];
    for (const [what, attachment, tune] of cases) {
        it(`${what}: the page stays, and the messages after it are drawn`, async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const config = new AparteConfig();
            tune(config);
            let threw = '';
            let html = '';
            try {
                const { container } = render(<div><h1>My app</h1><AparteChat config={config} messages={list(attachment)} /></div>);
                await wait();
                html = container.textContent ?? '';
            } catch (e) { threw = String(e); html = document.body.textContent ?? ''; }
            expect({ threw, app: html.includes('My app'), answer: html.includes('the answer'), last: html.includes('the last') })
                .toEqual({ threw: '', app: true, answer: true, last: true });
        });
    }
});
