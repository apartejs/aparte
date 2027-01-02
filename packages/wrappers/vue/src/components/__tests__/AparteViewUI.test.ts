import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineComponent, h, inject, provide, type PropType } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import type { AparteView, AparteViews } from '@aparte/core';
import { defineViews } from '@aparte/core/elements';
import AparteViewUI from '../AparteViewUI.vue';
import { isAparteElement } from '../../is-aparte-element';

defineViews();

/** Connected once and never moved: what a frame needs so as not to load twice. */
let connected = 0;
if (!customElements.get('count-connects')) customElements.define('count-connects', class extends HTMLElement { connectedCallback() { connected++; } });

type City = AparteView<{ city: string }>;
const settle = async () => { await flushPromises(); await flushPromises(); };
const pane = () => document.querySelector('aparte-views') as AparteViews;
const tabs = () => Array.from(pane().querySelectorAll('.aparte-views__name button'), (el) => el.textContent!.trim());
const boxes = () => Array.from(pane().querySelectorAll('.aparte-views__view'), (el) => el.textContent);

let made = 0;
const CityMap = defineComponent({
    props: { view: { type: Object as PropType<City>, required: true } },
    setup(props) {
        const mine = ++made;
        const theme = inject('theme', 'none');
        return () => h('button', { onClick: () => props.view.update({ label: props.view.data?.city }) }, [h('count-connects'), `${props.view.data?.city} ${theme} ${mine} ${props.view.shown}`]);
    },
});
const App = defineComponent({
    props: { label: { type: String, default: 'Map' }, on: { type: Boolean, default: true } },
    setup(props) {
        provide('theme', 'brass');
        return () => (props.on ? h(AparteViewUI as never, { type: 'map', label: props.label, items: (conversation: string | null) => [{ id: 'map:lyon', label: `Lyon, ${conversation}`, data: { city: 'Lyon' } }] }, { default: ({ view }: { view: City }) => h(CityMap, { view }) }) : null);
    },
});
const draw = () => mount(App, { global: { config: { compilerOptions: { isCustomElement: (tag: string) => isAparteElement(tag) || tag === 'count-connects' } } } as never });

describe('<AparteViewUI> (Vue)', () => {
    beforeEach(() => { made = connected = 0; document.body.append(document.createElement('aparte-views')); });
    afterEach(() => { document.body.replaceChildren(); });

    it('draws each view opened, with what the declaration injects, alive under another tab', async () => {
        const app = draw();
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
        app.unmount();
    });

    it('lets the view name its tab, and leaves with it', async () => {
        const app = draw();
        await settle();
        const id = pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        pane().querySelector<HTMLButtonElement>('.aparte-views__view button')!.click();
        expect(tabs()).toEqual(['Lyon']);
        pane().close(id);
        await settle();
        expect(boxes()).toEqual([]);
        app.unmount();
    });

    it('lists by name what a conversation has of it, each opening on itself', async () => {
        const app = draw();
        await settle();
        pane().visible = true;
        const place = [...pane().querySelectorAll<HTMLButtonElement>('.aparte-views__none button')].find((el) => el.textContent!.trim() === 'Lyon, null')!;
        place.click();
        await settle();
        expect(tabs()).toEqual(['Lyon, null']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
        app.unmount();
    });

    it('keeps what is open when a word of the declaration changes, and takes it back when it goes', async () => {
        const app = draw();
        await settle();
        // Absent is not `false`: a kind is in the list unless it says no.
        pane().visible = true;
        expect(pane().querySelector('.aparte-views__none')!.textContent).toContain('Map');
        pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        await app.setProps({ label: 'Atlas' });
        await settle();
        expect(tabs()).toEqual(['Atlas']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
        await app.setProps({ on: false });
        await settle();
        expect(tabs()).toEqual([]);
        expect(boxes()).toEqual([]);
        app.unmount();
    });
});
