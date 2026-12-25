// @vitest-environment jsdom
/** A name is held once: across the tabs of a browser where it has Web Locks, across this page where it has none. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserLocks } from '../../__tests__/browser-locks.js';
import { takeLock } from '../page-lock.js';

let own: PropertyDescriptor | undefined;
beforeEach(() => { own = Object.getOwnPropertyDescriptor(navigator, 'locks'); });
afterEach(() => { if (own) Object.defineProperty(navigator, 'locks', own); });
const give = (locks: unknown): void => { Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); };

describe.each([
    ['the locks of a browser', (): unknown => browserLocks()],
    ['the locks of a browser, slow to be free', (): unknown => browserLocks(20)],
    ['a page with none (http)', (): unknown => undefined],
    ['a page whose browser refuses them (a sandboxed frame)', (): unknown => ({ request: () => Promise.reject(new DOMException('refused', 'SecurityError')) })],
] as const)('%s', (_what, make) => {
    beforeEach(() => give(make()));

    it('somebody has it: no; once what gives it back has answered: yes', async () => {
        const first = await takeLock('a');
        expect(first).not.toBeNull();
        expect(await takeLock('a')).toBeNull();
        await first!();
        const next = await takeLock('a');
        expect(next).not.toBeNull();
        await next!();
    });

    it('waited for, it comes once they let go', async () => {
        const first = await takeLock('b');
        const got = vi.fn();
        const second = takeLock('b', true).then((release) => { got(); return release; });
        await new Promise((r) => { setTimeout(r, 30); });
        expect(got).not.toHaveBeenCalled();
        void first!();
        await (await second)!();
        expect(got).toHaveBeenCalledOnce();
    });

    it('another name is another matter', async () => {
        const [one, two] = [await takeLock('c'), await takeLock('d')];
        expect([one, two]).not.toContain(null);
        await Promise.all([one!(), two!()]);
    });
});
