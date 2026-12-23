// @vitest-environment jsdom
/**
 * The page behind an open `.aparte-dialog` does not scroll. `<html>` carries the mark the
 * stylesheet reads, while at least one is open, however it stopped being open.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { readAparteStylesheet } from '../../__tests__/read-stylesheet.js';
import { installDialogTriggersOnce } from '../dialog-triggers.js';

const MARK = 'data-aparte-dialog-shown';
const held = (): boolean => document.documentElement.hasAttribute(MARK);
/** A MutationObserver answers in a microtask. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function dialog(id: string, parent: Element = document.body): HTMLElement {
    const el = document.createElement('dialog');
    el.id = id;
    el.className = 'aparte-dialog';
    parent.append(el);
    return el;
}

beforeAll(() => installDialogTriggersOnce());
afterEach(async () => { document.body.innerHTML = ''; await settle(); });

describe('the page behind a dialog', () => {
    it('is held until the last of two is closed', async () => {
        const outer = dialog('outer');
        const inner = dialog('inner', outer);
        expect(held()).toBe(false);

        outer.setAttribute('open', '');
        inner.setAttribute('open', '');
        await settle();
        expect(held()).toBe(true);

        inner.removeAttribute('open');
        await settle();
        expect(held()).toBe(true);

        outer.removeAttribute('open');
        await settle();
        expect(held()).toBe(false);
    });

    it('is let go when an open dialog leaves the page without being closed', async () => {
        const el = dialog('gone');
        el.setAttribute('open', '');
        await settle();
        expect(held()).toBe(true);

        el.remove();
        await settle();
        expect(held()).toBe(false);
    });

    it("is not held by somebody else's dialog, nor by a disclosure", async () => {
        document.body.innerHTML = '<dialog id="theirs"></dialog><details></details>';
        for (const el of Array.from(document.body.children)) el.setAttribute('open', '');
        await settle();
        expect(held()).toBe(false);
    });

    it('is what the stylesheet reads', () => {
        expect(readAparteStylesheet()).toMatch(/html\[data-aparte-dialog-shown\] body \{\s*overflow: hidden;/);
    });
});
