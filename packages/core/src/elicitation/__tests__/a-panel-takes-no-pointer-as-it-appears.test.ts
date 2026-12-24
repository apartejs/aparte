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
const approval = () => buildApprovalPanel('Run it?', [{ value: 'yes', label: 'Approve' }], NOOP);
const question = () => buildElicitationPanel('Which?', { type: 'enum', options: [{ value: 'yes', label: 'Yes' }] }, NOOP);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

describe.each([['an approval', approval, '.aparte-approval-option'], ['a question', question, '.aparte-elic-option--command']])('%s', (_, build, first) => {
    const mount = () => {
        const panel = build();
        const settled = vi.fn();
        panel.onSettle(settled as never);
        document.body.append(panel.el);
        const option = panel.el.querySelector<HTMLElement>(first)!;
        return { panel, settled, click: (detail: number) => option.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })) };
    };

    it('takes no pointer for half a second, then takes it', () => {
        const { panel } = mount();
        expect(panel.el.style.pointerEvents).toBe('none');
        vi.advanceTimersByTime(499);
        expect(panel.el.style.pointerEvents).toBe('none');
        vi.advanceTimersByTime(1);
        expect(panel.el.style.pointerEvents).toBe('');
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
});
