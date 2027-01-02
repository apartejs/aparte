import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@angular/compiler';
import { Component, CUSTOM_ELEMENTS_SCHEMA, Injectable, inject, input, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { AparteView, AparteViews } from '@aparte/core';
import { defineViews } from '@aparte/core/elements';
import { AparteViewUIDirective } from '../aparte-view-ui.directive';

defineViews();

/** Connected once and never moved: what a frame needs so as not to load twice. */
let connected = 0;
if (!customElements.get('count-connects')) customElements.define('count-connects', class extends HTMLElement { connectedCallback() { connected++; } });

const pane = () => document.querySelector('aparte-views') as AparteViews;
const tabs = () => Array.from(pane().querySelectorAll('.aparte-views__name button'), (el) => el.textContent!.trim());
const boxes = () => Array.from(pane().querySelectorAll('.aparte-views__view'), (el) => el.textContent!.trim());

let made = 0;
@Injectable()
class ThemeService { readonly theme = 'brass'; }

@Component({
    selector: 'app-city-map',
    standalone: true,
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<button (click)="name()"><count-connects></count-connects>{{ city() }} {{ themes.theme }} {{ mine }} {{ view().shown }}</button>`,
})
class CityMapComponent {
    readonly themes = inject(ThemeService);
    readonly view = input.required<AparteView>();
    readonly mine = ++made;
    city(): string { return (this.view().data as { city: string }).city; }
    name(): void { this.view().update({ label: this.city() }); }
}

@Component({
    standalone: true,
    imports: [AparteViewUIDirective, CityMapComponent],
    providers: [ThemeService],
    template: `
      @if (on()) {
        <ng-template aparteViewUI="map" [label]="label()" [items]="places" let-view><app-city-map [view]="view" /></ng-template>
      }
    `,
})
class PageComponent {
    readonly on = signal(true);
    readonly label = signal('Map');
    readonly places = (conversation: string | null) => [{ id: 'map:lyon', label: `Lyon, ${conversation}`, data: { city: 'Lyon' } }];
}

describe('ng-template[aparteViewUI]', () => {
    let page: ComponentFixture<PageComponent>;
    const settle = async () => { await page.whenStable(); await Promise.resolve(); await Promise.resolve(); await page.whenStable(); };
    beforeEach(async () => {
        made = connected = 0;
        document.body.append(document.createElement('aparte-views'));
        TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
        page = TestBed.createComponent(PageComponent);
        await settle();
    });
    afterEach(() => { page.destroy(); TestBed.resetTestingModule(); document.body.replaceChildren(); });

    it('draws each view opened, with what the declaration injects, alive under another tab', async () => {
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
        const id = pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        pane().querySelector<HTMLButtonElement>('.aparte-views__view button')!.click();
        expect(tabs()).toEqual(['Lyon']);
        pane().close(id);
        await settle();
        expect(boxes()).toEqual([]);
    });

    it('lists by name what a conversation has of it, each opening on itself', async () => {
        pane().visible = true;
        const place = [...pane().querySelectorAll<HTMLButtonElement>('.aparte-views__none button')].find((el) => el.textContent!.trim() === 'Lyon, null')!;
        place.click();
        await settle();
        expect(tabs()).toEqual(['Lyon, null']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
    });

    it('keeps what is open when a word of the declaration changes, and takes it back when it goes', async () => {
        pane().open('map', { data: { city: 'Lyon' } });
        await settle();
        page.componentInstance.label.set('Atlas');
        await settle();
        expect(tabs()).toEqual(['Atlas']);
        expect(boxes()).toEqual(['Lyon brass 1 true']);
        page.componentInstance.on.set(false);
        await settle();
        expect(tabs()).toEqual([]);
        expect(boxes()).toEqual([]);
    });
});
