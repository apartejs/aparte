/**
 * A tag nothing defines stays an empty element, with no error anywhere. The root defines the chat
 * alone, so a page that writes a launcher or a list by hand is told which line brings it.
 *
 * `vitest.elements.ts` leaves this file alone: it needs tags nothing has defined.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../index.js';
import { page } from '../roles/page.js';
import { AparteClient } from '../index.js';

let warn: ReturnType<typeof vi.spyOn>;
const said = (): string[] => warn.mock.calls.map(([text]) => String(text)).filter((text) => text.includes('nothing defines it'));
const add = (html: string, at: Element | ShadowRoot = document.body): void => { const box = document.createElement('div'); box.innerHTML = html; at.append(box); };

beforeEach(() => { vi.useFakeTimers(); warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { document.body.replaceChildren(); vi.runOnlyPendingTimers(); vi.useRealTimers(); warn.mockRestore(); page.warned.clear(); });

describe('a tag that nothing defines', () => {
    it('is named once, with the line to write, two seconds after a chat has arrived', () => {
        add('<aparte-launcher></aparte-launcher><aparte-launcher><aparte-chat></aparte-chat></aparte-launcher>');
        vi.advanceTimersByTime(1900);
        expect(said()).toEqual([]);
        vi.advanceTimersByTime(200);
        expect(said()).toHaveLength(1);
        expect(said()[0]).toContain('<aparte-launcher>');
        expect(said()[0]).toContain("Import '@aparte/core/all', or call defineLauncher() of '@aparte/core/elements'");
        // Another chat, later: it was said.
        add('<aparte-chat></aparte-chat>');
        vi.advanceTimersByTime(2100);
        expect(said()).toHaveLength(1);
    });

    it('is named on a page whose client starts before any chat is there', () => {
        add('<aparte-scroll-rail></aparte-scroll-rail>');
        const client = new AparteClient();
        client.start();
        vi.advanceTimersByTime(2100);
        client.stop();
        expect(said()).toEqual([expect.stringContaining('defineScrollRail()')]);
    });

    it('of our kit, says where it is', () => {
        const get = customElements.get.bind(customElements); // the test setup defined it
        const there = vi.spyOn(customElements, 'get').mockImplementation((tag) => (tag === 'aparte-select' ? undefined : get(tag)));
        add('<aparte-chat></aparte-chat><aparte-select></aparte-select>');
        vi.advanceTimersByTime(2100);
        there.mockRestore();
        expect(said()).toEqual([expect.stringMatching(/<aparte-select>.*setupAparteKit\(\) of '@aparte\/kit'/)]);
    });

    it('is named in a shadow root', () => {
        const host = document.createElement('div');
        document.body.append(host);
        add('<aparte-chat></aparte-chat><aparte-context></aparte-context>', host.attachShadow({ mode: 'open' }));
        vi.advanceTimersByTime(2100);
        expect(said()).toEqual([expect.stringContaining('<aparte-context>')]);
    });

    it('says nothing of a plugin\'s tag, of an app\'s, or of a page that has them all', () => {
        add('<aparte-chat></aparte-chat><aparte-terminal></aparte-terminal><aparte-of-mine></aparte-of-mine><my-panel></my-panel>');
        vi.advanceTimersByTime(2100);
        expect(said()).toEqual([]);
    });

    it('says nothing when the definition comes in between', async () => {
        const { defineSplit } = await import('../elements.js');
        add('<aparte-split><aparte-chat></aparte-chat></aparte-split>');
        vi.advanceTimersByTime(1000);
        defineSplit();
        vi.advanceTimersByTime(1100);
        expect(said()).toEqual([]);
    });
});
