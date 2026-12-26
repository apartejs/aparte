/**
 * Page-level helpers. Anything chat-specific lives on the {@link ChatPage} page
 * object (`./chat.ts`) — selectors belong in exactly one place.
 */

import type { Page } from '@playwright/test';

/**
 * Start collecting uncaught page errors, filtering the benign Chromium
 * "ResizeObserver loop completed with undelivered notifications" notice — the
 * viewport's layout-mutating ResizeObserver (auto-scroll) can emit it, and it
 * would otherwise flake the "no errors" assertion every spec makes.
 *
 * Returns the array, which fills as errors occur. Every test asserts it empty:
 * a rendering bug that only shows as a console throw must fail the suite.
 */
export function collectPageErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', (e) => {
        if (/ResizeObserver loop/i.test(e.message)) return;
        errors.push(e.message);
    });
    return errors;
}

/**
 * Presses a key that moves the focus, and comes back once it has moved. A library may move it a moment after the key: Radix
 * waits for a timer. Looked at before that, the focus is still where it was, one more press goes out, and a loop that
 * looks after each press goes past what it wanted, always one behind. A key that moves nothing is given a second.
 */
export async function pressToMove(page: Page, key: string): Promise<void> {
    // Some lists keep the focus on their box and name the entry it is on.
    const from = await page.evaluateHandle(() => ({ el: document.activeElement, on: document.activeElement?.getAttribute('aria-activedescendant') }));
    await page.keyboard.press(key);
    await page.waitForFunction(({ el, on }) => document.activeElement !== el || el?.getAttribute('aria-activedescendant') !== on, from, { timeout: 1000 }).catch(() => {});
    await from.dispose();
}
