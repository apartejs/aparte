// @vitest-environment jsdom
/**
 * A card draws its buttons itself: `ctx.action()` hands one back, a public promise, and a gallery's
 * lightbox is the browser's own dialog. They wear what the buttons around them wear, whatever the
 * chat's kit, and follow one set later without losing the focus or what an app put on them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { AparteConfig, aparteGlobalConfig, attachConfig, runWithConfig, type AparteKit, type AparteToolCallSegment } from '@aparte/core';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import { setupMediaCard } from '../media/index.js';
import { setupPlaceCard } from '../place/index.js';
import { setupProductCard } from '../product/index.js';

/** A library of components, with the classes it gives to what stays drawn by aparté. */
const library = (): AparteKit => libraryKit({ button: { root: (p) => `lib lib-${p.emphasis}${p.tone === 'neutral' ? '' : ` lib-${p.tone}`}` }, dialog: { root: 'lib-dialog', close: 'lib' } });

const PICTURES = { title: 'Trip', items: [{ src: 'https://cdn.example/1.jpg', title: 'One' }, { src: 'https://cdn.example/2.jpg', title: 'Two' }] };
const PLACES = { title: 'Near you', places: [{ name: 'Enzo', address: '1 Rue A' }, { name: 'Café', address: '2 Rue B' }] };
const OFFER = { name: 'Shoes', price: 40, currency: 'EUR', actions: [{ label: 'Buy', id: 'buy', primary: true }, { label: 'Compare', id: 'compare' }] };

const stops: Array<() => void> = [];
const segment = (tool: string, data: unknown): AparteToolCallSegment => ({
    id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 'c1', name: tool, input: {} }, structuredResult: data, result: JSON.stringify(data),
});
function draw(tool: string, data: unknown): HTMLElement {
    const out = aparteGlobalConfig.getToolRenderer(tool)!.render(segment(tool, data)) as HTMLElement;
    document.body.append(out);
    return out;
}
/** What a bubble does for each of its rows when the kit moved. */
const relabel = (card: HTMLElement, tool: string, data: unknown): void => aparteGlobalConfig.getToolRenderer(tool)!.relabel!(card, segment(tool, data));

afterEach(() => {
    while (stops.length) stops.pop()!();
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
});

interface Place { name: string; tool: string; data: unknown; setup(): void; selector: string; today: string; kept: string }
const strip = (): void => { aparteGlobalConfig.setImagePolicy(['*']); stops.push(setupMediaCard({ tool: 'media', variant: 'strip' })); };
const PLACES_OF: Place[] = [
    { name: 'the arrow of a row of slides', tool: 'media', data: PICTURES, setup: strip, selector: '.aparte-rich-card__nav--next', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-btn--surface', kept: 'aparte-rich-card__nav' },
    { name: 'a button that shows the pictures', tool: 'media', data: PICTURES, setup: () => { stops.push(setupMediaCard({ tool: 'media' })); }, selector: '.aparte-rich-card__images-show', today: 'aparte-btn aparte-btn--sm aparte-btn--ghost', kept: 'aparte-rich-card__images-show' },
    { name: 'the act of a card', tool: 'shoes', data: OFFER, setup: () => { stops.push(setupProductCard({ tool: 'shoes' })); }, selector: '.aparte-product__action:first-child', today: 'aparte-btn aparte-btn--sm aparte-btn--primary aparte-btn--solid', kept: 'aparte-rich-card__action aparte-product__action' },
    { name: 'another act of it', tool: 'shoes', data: OFFER, setup: () => { stops.push(setupProductCard({ tool: 'shoes' })); }, selector: '.aparte-product__action:last-child', today: 'aparte-btn aparte-btn--sm aparte-btn--surface', kept: 'aparte-rich-card__action aparte-product__action' },
    { name: 'a button of a tile', tool: 'near', data: PLACES, setup: () => { stops.push(setupPlaceCard({ tool: 'near' })); }, selector: '.aparte-place--tile .aparte-place__action', today: 'aparte-btn aparte-btn--sm aparte-btn--surface', kept: 'aparte-rich-card__action aparte-place__action' },
    {
        name: 'the arrow of the lightbox', tool: 'media', data: PICTURES, setup: strip, selector: '.aparte-media__lb-nav--next', today: 'aparte-btn aparte-btn--icon aparte-btn--circle aparte-btn--surface', kept: 'aparte-media__lb-nav',
    },
    { name: 'the close button of the lightbox', tool: 'media', data: PICTURES, setup: strip, selector: '.aparte-media__lb-close', today: 'aparte-btn aparte-btn--icon aparte-btn--sm aparte-btn--ghost aparte-dialog__close', kept: 'aparte-media__lb-close' },
];

describe.each(PLACES_OF)('$name', ({ tool, data, setup, selector, today, kept }) => {
    const mount = (): HTMLElement => {
        setup();
        const card = draw(tool, data);
        card.querySelector<HTMLElement>('.aparte-media__tile')?.click();
        return card;
    };
    const here = (card: HTMLElement): string[] => [...card.querySelector(selector)!.classList];

    it('wears our kit as it always has', () => {
        const worn = here(mount());
        expect(worn).toEqual(expect.arrayContaining([...today.split(' '), ...kept.split(' ')]));
        expect(worn.join(' ')).not.toContain('aparte-n-');
    });

    it('with no kit, is drawn like the buttons around it; beside a library, with the classes it gives', () => {
        aparteGlobalConfig.setKit(null);
        const card = mount();
        expect(here(card)).toEqual(expect.arrayContaining(['aparte-n-btn', ...kept.split(' ')]));
        expect(here(card).join(' ')).not.toContain('aparte-btn');
        aparteGlobalConfig.setKit(libraryKit());
        relabel(card, tool, data);
        expect(here(card)).toContain('aparte-n-btn');
    });

    it('follows a kit set later, with the focus and what the app put on it', () => {
        const card = mount();
        const button = card.querySelector<HTMLButtonElement>(selector)!;
        button.disabled = false; // nothing overflows in jsdom, so an arrow is off
        button.focus();
        button.classList.add('of-the-app');
        for (const [kit, worn] of [[null, 'aparte-n-btn'], [library(), 'lib'], [aparteKit, 'aparte-btn']] as const) {
            aparteGlobalConfig.setKit(kit);
            relabel(card, tool, data);
            expect([...button.classList]).toEqual(expect.arrayContaining([worn, 'of-the-app', ...kept.split(' ')]));
            expect(button.className.match(/(^|\s)(aparte-btn|aparte-n-btn|lib)(?=\s|$)/g)).toHaveLength(1);
            expect(document.activeElement).toBe(button);
        }
        expect([...button.classList]).toEqual(expect.arrayContaining(today.split(' ')));
    });
});

describe('the lightbox', () => {
    it('is a dialog of the kit in place, and still one the page closes from outside', () => {
        strip();
        const open = (): HTMLElement => {
            const card = draw('media', PICTURES);
            card.querySelector<HTMLElement>('.aparte-media__tile')!.click();
            return card.querySelector<HTMLElement>('dialog')!;
        };
        expect([...open().classList]).toEqual(expect.arrayContaining(['aparte-dialog', 'aparte-dialog--lg', 'aparte-media__lightbox']));
        aparteGlobalConfig.setKit(null);
        const plain = open();
        expect([...plain.classList]).toEqual(expect.arrayContaining(['aparte-n-dialog', 'aparte-dialog', 'aparte-media__lightbox']));
        expect(plain.querySelector('h2')!.className).toContain('aparte-n-title');
        aparteGlobalConfig.setKit(library());
        expect([...open().classList]).toEqual(expect.arrayContaining(['lib-dialog', 'aparte-dialog']));
    });
});

describe('a card set up on the page, in a chat with a kit of its own', () => {
    it('wears the kit of the chat, drawn, said again, and drawn again after a change', async () => {
        const own = new AparteConfig();
        own.setKit(library());
        const chat = document.createElement('div');
        attachConfig(chat, own);
        document.body.append(chat);
        const handle = setupProductCard({ tool: 'shoes', actions: () => [{ label: 'Save', id: 'save' }] });
        stops.push(handle);
        const renderer = aparteGlobalConfig.getToolRenderer('shoes')!;
        const card = runWithConfig(own, () => renderer.render(segment('shoes', OFFER))) as HTMLElement;
        chat.append(card);
        const worn = (): string[] => [...card.querySelectorAll('button')].map((b) => b.className.split(' ').find((c) => /^(lib|aparte-btn|aparte-n-btn)$/.test(c)) ?? '');
        expect(new Set(worn())).toEqual(new Set(['lib']));
        handle.refresh();
        expect(new Set(worn())).toEqual(new Set(['lib']));
        renderer.update!(card, segment('shoes', { ...OFFER, name: 'Boots' }));
        expect(new Set(worn())).toEqual(new Set(['lib']));
    });
});
