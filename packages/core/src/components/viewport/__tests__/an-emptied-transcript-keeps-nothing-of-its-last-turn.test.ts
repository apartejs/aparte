// @vitest-environment jsdom
/**
 * A transcript that empties lets go of what its last turn took in the layout before the browser
 * lays the page out, not a frame later.
 *
 * Under `centerWhenEmpty` an empty viewport takes its content's height, and three things of the
 * last turn still counted in it: the room kept under the reply, the clearance of an overlaid
 * composer, and the scroll button when it was showing. The viewport's own ResizeObserver took them
 * away while reporting that height, so the report changed the size it was reporting and the
 * browser said "ResizeObserver loop completed with undelivered notifications" — on every new chat,
 * under every wrapper, with an overlaid composer. No exception, and nothing to see; an error monitor
 * records it all the same, and so does the console of an Angular app, whose template listens to
 * the window's errors since Angular 20.
 *
 * jsdom lays nothing out, so the heights here are the stylesheet's, written by hand, and the
 * observer is called by the test. The loop itself is watched in a browser
 * (`e2e/tests/chat-site.spec.ts`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const reports: Array<() => void> = [];

class CapturingResizeObserver {
    constructor(cb: ResizeObserverCallback) { reports.push(() => cb([], this as unknown as ResizeObserver)); }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}

const VIEW = 600;
const COMPOSER = 104;
const WELCOME = 66;
const BUTTON = 36;

/** A wrapper's shell with one exchange in it, and the reader scrolled up in it. */
function mount(overlay: boolean): { empty: () => void; height: () => number; left: () => Record<string, number | boolean> } {
    const shell = document.createElement('div');
    shell.className = 'aparte-chat-container';
    if (overlay) shell.setAttribute('overlay-composer', '');
    const vp = document.createElement('aparte-chat-viewport');
    vp.setAttribute('framework-managed', '');
    const composer = document.createElement('div');
    shell.append(vp, composer);
    document.body.appendChild(shell);

    const bubbles = ['user', 'assistant'].map((role) => {
        const bubble = document.createElement('aparte-chat-bubble');
        bubble.setAttribute('data-role', role);
        return bubble;
    });
    vp.append(...bubbles);

    const px = (name: string): number => parseFloat(vp.style.getPropertyValue(name)) || 0;
    const shown = (): boolean => !vp.querySelector('.aparte-scroll-btn')!.classList.contains('aparte-scroll-btn--hidden');
    const isEmpty = (): boolean => !vp.querySelector('aparte-chat-bubble');
    const extra = (): number => px('--aparte-fw-spacer') + px('--aparte-bottom-inset');
    // Filled, it takes the room there is; empty, its content's height (shell.css).
    const height = (): number => isEmpty() ? WELCOME + extra() + (shown() ? BUTTON : 0) : VIEW;
    const rect = (top: number, bottom: number): DOMRect => ({
        top, bottom, height: bottom - top, left: 0, right: 800, width: 800, x: 0, y: top, toJSON: () => ({}),
    }) as DOMRect;
    Object.defineProperties(vp, {
        clientHeight: { configurable: true, get: height },
        // The question starts 700px down, and what lies under it is shorter than the view.
        scrollHeight: { configurable: true, get: () => isEmpty() ? height() : 1100 + extra() },
        scrollTop: { configurable: true, get: () => 0, set: () => {} },
    });
    vp.getBoundingClientRect = () => rect(0, height());
    bubbles[0]!.getBoundingClientRect = () => rect(700, 740);
    composer.getBoundingClientRect = () => isEmpty() ? rect(height(), height() + COMPOSER) : rect(VIEW - COMPOSER, VIEW);

    return {
        // What a framework does in one pass: the bubbles go, the shell says it is empty.
        empty: () => {
            for (const bubble of bubbles) bubble.remove();
            shell.setAttribute('data-aparte-empty', '');
        },
        height,
        left: () => ({ room: px('--aparte-fw-spacer'), clearance: px('--aparte-bottom-inset'), button: shown() }),
    };
}

beforeEach(async () => {
    reports.length = 0;
    vi.stubGlobal('ResizeObserver', CapturingResizeObserver);
    await import('../aparte-chat-viewport.js');
    await customElements.whenDefined('aparte-chat-viewport');
});

afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

describe('a transcript that empties', () => {
    it.each([
        ['in the flow', false],
        ['under an overlaid composer', true],
    ])('has its final height by the time the browser lays it out, %s', async (_name, overlay) => {
        const { empty, height, left } = mount(overlay);
        for (const report of reports) report();
        expect(left(), 'the last turn holds room, and the button shows').toEqual({
            room: expect.any(Number),
            clearance: overlay ? COMPOSER : 0,
            button: true,
        });
        expect(left().room, 'the last turn holds room').toBeGreaterThan(0);

        empty();
        // The observer's turn comes in the frame that is running when the framework renders in an
        // animation frame, as Angular does: after the microtasks, before any other frame.
        await Promise.resolve();
        const laidOut = height();
        for (const report of reports) report();

        expect(height(), 'the report changed the size it reports').toBe(laidOut);
        expect(left()).toEqual({ room: 0, clearance: 0, button: false });
    });
});
