import React, { createContext, StrictMode, useContext, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { AparteView, AparteViews } from '@aparte/core';
import { defineViews } from '@aparte/core/elements';
import { AparteViewUI } from '../components/AparteViewUI';

defineViews();

/** Connected once and never moved: what a frame needs so as not to load twice. */
let connected = 0;
if (!customElements.get('count-connects')) customElements.define('count-connects', class extends HTMLElement { connectedCallback() { connected++; } });

const settle = () => act(async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); });
const pane = () => document.querySelector('aparte-views') as AparteViews;
const tabs = () => Array.from(pane().querySelectorAll('.aparte-views__name button'), (el) => el.textContent!.trim());
const boxes = () => Array.from(pane().querySelectorAll('.aparte-views__view'), (el) => el.textContent);

const Theme = createContext('none');
let made = 0;
function City({ view }: { view: AparteView<{ city: string }> }) {
    const [mine] = useState(() => ++made);
    const theme = useContext(Theme);
    return <button onClick={() => view.update({ label: view.data?.city })}>{React.createElement('count-connects')}{`${view.data?.city} ${theme} ${mine} ${view.shown}`}</button>;
}
const App = ({ label = 'Map', on = true }: { label?: string; on?: boolean }) => (
    <Theme.Provider value="brass">
        {on && <AparteViewUI<{ city: string }> type="map" label={label} opens={{ locate: (call) => ({ data: { city: String(call.toolCall.input['city']) } }) }} items={(conversation) => [{ id: 'map:lyon', label: `Lyon, ${conversation}`, data: { city: 'Lyon' } }]}>{(view) => <City view={view} />}</AparteViewUI>}
    </Theme.Provider>
);

describe('<AparteViewUI>', () => {
    beforeEach(() => { made = connected = 0; document.body.append(document.createElement('aparte-views')); });
    afterEach(() => { cleanup(); document.body.replaceChildren(); });

    it('draws each view opened, in the contexts of the declaration, alive under another tab', async () => {
        render(<App />);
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
        render(<App />);
        await settle();
        const id = pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        act(() => pane().querySelector<HTMLButtonElement>('.aparte-views__view button')!.click());
        expect(tabs()).toEqual(['Lyon']);
        pane().close(id);
        await settle();
        expect(boxes()).toEqual([]);
    });

    it('lists by name what a conversation has of it, each opening on itself', async () => {
        render(<App />);
        await settle();
        pane().visible = true;
        const place = [...pane().querySelectorAll<HTMLButtonElement>('.aparte-views__none button')].find((el) => el.textContent!.trim() === 'Lyon, null')!;
        place.click();
        await settle();
        expect(tabs()).toEqual(['Lyon, null']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
    });

    it('keeps what is open when a word of the declaration changes, and takes it back when it goes', async () => {
        const { rerender } = render(<App />);
        await settle();
        pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        rerender(<App label="Atlas" />);
        await settle();
        expect(tabs()).toEqual(['Atlas']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
        rerender(<App on={false} />);
        await settle();
        expect(tabs()).toEqual([]);
        expect(boxes()).toEqual([]);
    });

    it('is declared once under StrictMode', async () => {
        render(<StrictMode><App /></StrictMode>);
        await settle();
        pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        expect(tabs()).toEqual(['Map']);
        expect(boxes()).toHaveLength(1);
        expect(boxes()[0]).toContain('Lyon brass');
    });
});
