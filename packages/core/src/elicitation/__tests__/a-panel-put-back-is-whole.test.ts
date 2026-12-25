// @vitest-environment jsdom
/**
 * An app may build a panel ahead of showing it, or take it away and put it back. The roles of what stays out of the page are let
 * go of, and it has to be whole again as it shows, even where nothing is drawn meanwhile: a tab behind another one measures
 * nothing, and a panel put back at the size it had says nothing either. There is no `ResizeObserver` here, as there.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { page } from '../../roles/page.js';
import { buildApprovalPanel } from '../approval-panel.js';
import { buildElicitationPanel } from '../panel.js';

const NOOP = (): void => { /* the panel's onChange, unused here */ };
const approval = () => buildApprovalPanel('Run it?', [{ value: 'yes', label: 'Approve' }, { value: 'no', label: 'Reject' }], NOOP);
const question = () => buildElicitationPanel('Which?', { type: 'enum', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }], allowOther: false }, NOOP);
const wait = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });
/** Something else leaves the page, and what was asked for out of it is let go of. */
const away = async (): Promise<void> => { document.body.appendChild(document.createElement('i')).remove(); await wait(200); };

afterEach(() => { document.body.innerHTML = ''; });

describe.each([['an approval', approval], ['a question', question]] as const)('%s', (_, build) => {
    it('is whole when it shows, built ahead of it or put back', async () => {
        const panel = build(), settled = vi.fn(), modal = document.body.appendChild(document.createElement('section'));
        panel.onSettle(settled as never);
        const buttons = (): number => panel.el.querySelectorAll('button').length;
        const whole = buttons();
        expect(whole).toBeGreaterThanOrEqual(2);
        await away();
        expect(buttons(), 'let go of').toBe(0);
        for (let time = 0; time < 2; time++) {
            modal.append(panel.el);
            await wait(0);
            expect(buttons(), time ? 'put back' : 'shown').toBe(whole);
            panel.el.remove();
            await away();
        }
        modal.append(panel.el);
        await wait(0);
        panel.el.querySelector('button')!.click();
        expect(settled).toHaveBeenCalledOnce();
    });
});

it('a panel nobody holds any more is not kept for that', () => {
    const before = page.moved.size;
    vi.stubGlobal('WeakRef', class { deref(): undefined { return undefined; } });
    approval();
    vi.unstubAllGlobals();
    expect(page.moved.size).toBe(before + 1);
    for (const tell of page.moved) tell();
    expect(page.moved.size).toBe(before);
});
