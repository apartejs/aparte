// @vitest-environment jsdom
/**
 * The next question lands under the pointer that answered the one before.
 *
 * `e2e/tests/a-double-click-is-one-act.spec.ts` proves it with a real mouse, in the three engines;
 * this holds the two builders to it, since an app that writes its own presenter calls them too.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildApprovalPanel } from '../approval-panel.js';
import { buildElicitationPanel } from '../panel.js';

const NOOP = (): void => { /* the panel's onChange, unused here */ };
const approval = () => buildApprovalPanel('Run it?', [{ value: 'yes', label: 'Allow' }], NOOP);
const question = () => buildElicitationPanel('Which?', { type: 'enum', options: [{ value: 'yes', label: 'Yes' }] }, NOOP);

// The half second starts at a frame, and Vitest leaves frames alone unless they are named.
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe.each([['an approval', approval, '.aparte-approval-option'], ['a question', question, '.aparte-elic-option--command']])('%s', (_, build, first) => {
    const mount = () => {
        const panel = build();
        const settled = vi.fn();
        panel.onSettle(settled as never);
        document.body.append(panel.el);
        const option = panel.el.querySelector<HTMLElement>(first)!;
        const send = (target: Element, type: string, detail: number) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail }));
        return { panel, settled, click: (detail: number) => send(option, 'click', detail), press: (type: string, detail: number) => send(panel.el, type, detail) };
    };

    it('takes no pointer for half a second, then takes it', () => {
        const { panel } = mount();
        const held = () => Array.from(panel.el.children, (part) => (part as HTMLElement).style.pointerEvents);
        expect(new Set(held())).toEqual(new Set(['none']));
        vi.advanceTimersToNextFrame();
        vi.advanceTimersByTime(499);
        expect(new Set(held())).toEqual(new Set(['none']));
        vi.advanceTimersByTime(1);
        expect(new Set(held())).toEqual(new Set(['']));
    });

    it('counts from when it is drawn, not from when it was made: a slow page shows it later', () => {
        const draw: FrameRequestCallback[] = [];
        const slow = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((then) => draw.push(then));
        const { panel } = mount();
        const part = panel.el.firstElementChild as HTMLElement;
        vi.advanceTimersByTime(2000);
        expect(part.style.pointerEvents, 'nobody has seen it yet').toBe('none');
        for (const then of draw) then(performance.now());
        vi.advanceTimersByTime(499);
        expect(part.style.pointerEvents).toBe('none');
        vi.advanceTimersByTime(1);
        expect(part.style.pointerEvents).toBe('');
        slow.mockRestore();
    });

    it('keeps the focus where opening it put it, under an early press', () => {
        const { press } = mount();
        expect(press('mousedown', 2), 'the browser moves the focus unless the press is prevented').toBe(false);
        vi.advanceTimersToNextFrame();
        vi.advanceTimersByTime(500);
        expect(press('mousedown', 1)).toBe(true);
    });

    it('answers the keyboard and a screen reader at once: a click with no count', () => {
        const { settled, click } = mount();
        click(0);
        expect(settled).toHaveBeenCalledTimes(1);
    });

    it('leaves out the end of a slower double click, begun on what was there before', () => {
        const { settled, click } = mount();
        vi.advanceTimersByTime(700);
        click(2);
        expect(settled).not.toHaveBeenCalled();
        // Only that one: a person who goes on clicking is on this panel now.
        click(3);
        expect(settled).toHaveBeenCalledTimes(1);
    });

    it('is not taken in by a series whose second click came early', () => {
        const { settled, click, press } = mount();
        press('click', 2);
        vi.advanceTimersByTime(600);
        click(3);
        expect(settled).not.toHaveBeenCalled();
    });
});
