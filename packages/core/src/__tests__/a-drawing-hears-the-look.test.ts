/** `@aparte/core/drawing`: a chart has colours of its own, which no sheet changes under it. */
import { afterEach, expect, it, vi } from 'vitest';
import { watchTheme } from '../drawing.js';

const settle = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });

afterEach(() => {
    vi.unstubAllGlobals();
    for (const name of ['data-aparte-theme', 'data-aparte-skin', 'data-aparte-palette']) document.documentElement.removeAttribute(name);
    document.body.replaceChildren();
});

it('hears the theme, the skin and the palette, on the page, on a chat, and in a shadow root it is given', async () => {
    const changed = vi.fn();
    const watch = watchTheme(changed);
    const chat = document.body.appendChild(document.createElement('div'));
    const shadow = document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'open' });
    const inside = shadow.appendChild(document.createElement('div'));
    watch.add(shadow);
    let heard = 0;
    for (const el of [document.documentElement, chat, inside]) {
        for (const [name, value] of [['data-aparte-theme', 'dark'], ['data-aparte-skin', 'ocean'], ['data-aparte-skin', 'night'], ['data-aparte-palette', 'nord']] as const) {
            el.setAttribute(name, value);
            await settle();
            expect(changed, `${name}=${value}`).toHaveBeenCalledTimes(++heard);
        }
    }
    watch.stop();
    chat.setAttribute('data-aparte-skin', 'other');
    await settle();
    expect(changed).toHaveBeenCalledTimes(heard);
});

it("hears the system's colour scheme, until it stops", () => {
    const listeners = new Set<() => void>();
    vi.stubGlobal('matchMedia', () => ({ addEventListener: (_: string, l: () => void) => listeners.add(l), removeEventListener: (_: string, l: () => void) => listeners.delete(l) }));
    const changed = vi.fn();
    const watch = watchTheme(changed);
    for (const listener of listeners) listener();
    expect(changed).toHaveBeenCalledTimes(1);
    watch.stop();
    expect(listeners.size).toBe(0);
});

it('does nothing on a server', () => {
    vi.stubGlobal('document', undefined);
    const watch = watchTheme(() => { throw new Error('nothing to hear'); });
    expect(() => { watch.add(undefined as never); watch.stop(); }).not.toThrow();
});
