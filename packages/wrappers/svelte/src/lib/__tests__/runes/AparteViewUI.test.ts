import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import type { AparteViews } from '@aparte/core';
import { defineViews } from '@aparte/core/elements';
import ViewUIHost from './ViewUIHost.svelte';
import { seen } from './ViewUICity.svelte';

defineViews();

/** Connected once and never moved: what a frame needs so as not to load twice. */
let connected = 0;
if (!customElements.get('count-connects')) customElements.define('count-connects', class extends HTMLElement { connectedCallback() { connected++; } });

const settle = async () => { await tick(); await Promise.resolve(); await Promise.resolve(); flushSync(); };
const pane = () => document.querySelector('aparte-views') as AparteViews;
const tabs = () => Array.from(pane().querySelectorAll('.aparte-views__name button'), (el) => el.textContent!.trim());
const boxes = () => Array.from(pane().querySelectorAll('.aparte-views__view'), (el) => el.textContent!.trim());

describe('<AparteViewUI> for Svelte 5', () => {
    beforeEach(() => { seen.made = connected = 0; document.body.append(document.createElement('aparte-views')); });
    afterEach(() => { cleanup(); document.body.replaceChildren(); });

    it('draws each view opened, with the contexts of the declaration, alive under another tab', async () => {
        render(ViewUIHost);
        await settle();
        const first = pane().open('map', { data: { city: 'Lyon' } });
        pane().open('map', { data: { city: 'Lille' } });
        await settle();
        expect(tabs()).toEqual(['Map', 'Map 2']);
        expect(boxes()).toEqual(['Lyon brass 1 false', 'Lille brass 2 true']);
        pane().show(first);
        await settle();
        expect(boxes()).toEqual(['Lyon brass 1 true', 'Lille brass 2 false']);
        expect(connected).toBe(2);
    });

    it('lets the view name its tab, and leaves with it', async () => {
        render(ViewUIHost);
        await settle();
        const id = pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        pane().querySelector<HTMLButtonElement>('.aparte-views__view button')!.click();
        expect(tabs()).toEqual(['Lyon']);
        pane().close(id);
        await settle();
        expect(boxes()).toEqual([]);
    });

    it('lists by name what a conversation has of it, each opening on itself', async () => {
        render(ViewUIHost);
        await settle();
        pane().visible = true;
        const place = [...pane().querySelectorAll<HTMLButtonElement>('.aparte-views__none button')].find((el) => el.textContent!.trim() === 'Lyon, null')!;
        place.click();
        await settle();
        expect(tabs()).toEqual(['Lyon, null']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
    });

    it('keeps what is open when a word of the declaration changes, and takes it back when it goes', async () => {
        const { rerender } = render(ViewUIHost);
        await settle();
        pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        await rerender({ label: 'Atlas' });
        await settle();
        expect(tabs()).toEqual(['Atlas']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
        await rerender({ on: false });
        await settle();
        expect(tabs()).toEqual([]);
        expect(boxes()).toEqual([]);
    });
});
