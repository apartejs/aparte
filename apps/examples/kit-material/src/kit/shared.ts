import { Component, Directive, ElementRef, Injectable, OnDestroy, computed, effect, inject, input, output, ChangeDetectionStrategy, type StaticProvider } from '@angular/core';
import { Directionality, type Direction } from '@angular/cdk/bidi';
import { OverlayContainer } from '@angular/cdk/overlay';
import { ROLE_SLOT } from '@aparte/angular/kit';

/** What floats opens in the layer core gives, never in the body. */
@Injectable()
export class LayerContainer extends OverlayContainer {
  private readonly slot = inject(ROLE_SLOT);
  override getContainerElement() {
    const el = super.getContainerElement(), { layer } = this.slot;
    if (el.parentNode !== layer) layer.append(el);
    return el;
  }
  protected override _createContainer() {
    this._containerElement = document.createElement('div');
    this._containerElement.className = 'cdk-overlay-container';
  }
}
/** The direction of the chat, not of the page. */
@Injectable()
export class SlotDirection extends Directionality {
  private readonly slot = inject(ROLE_SLOT);
  constructor() { super(); this.valueSignal.set(this.slot.dir); }
  override get value(): Direction { return this.slot?.dir ?? 'ltr'; }
}
export const providers: StaticProvider[] = [
  { provide: OverlayContainer, useClass: LayerContainer, deps: [] }, { provide: Directionality, useClass: SlotDirection, deps: [] },
];

/** Material's drawings for the names core uses. Material Icons, Apache 2.0. */
const PATHS: Record<string, string> = {
  copy: 'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
  check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  retry: 'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  thumbUp: 'M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z',
  thumbDown: 'M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.47-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.59-6.59c.36-.36.58-.86.58-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z',
  info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  more: 'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
  pin: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
  archive: 'M20.54 5.23l-1.39-1.68C18.88 3.21 18.47 3 18 3H6c-.47 0-.88.21-1.16.55L3.46 5.23C3.17 5.57 3 6.02 3 6.5V19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6.5c0-.48-.17-.93-.46-1.27zM12 17.5 6.5 12H10v-2h4v2h3.5L12 17.5zM5.12 5l.81-1h12l.94 1H5.12z',
  trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  folder: 'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z',
  send: 'M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z',
  stop: 'M6 6h12v12H6z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
};
@Component({
  selector: 'aparte-mat-icon', changeDetection: ChangeDetectionStrategy.OnPush, host: { class: 'mat-icon aparte-mat-icon', 'aria-hidden': 'true' },
  template: `@if (path()) {<svg viewBox="0 0 24 24" fill="currentColor"><path [attr.d]="path()" /></svg>}`,
})
export class Icon {
  readonly name = input<string | null>(null);
  protected readonly path = computed(() => PATHS[this.name() ?? '']);
  constructor() {
    const slot = inject(ROLE_SLOT), el = inject(ElementRef).nativeElement as HTMLElement;
    // A name Material has no drawing for: core's own SVG, which is code and not a content of the chat.
    let own: HTMLElement | null = null;
    effect(() => { const name = this.name(); own?.remove(); own = null; if (name && !PATHS[name]) { own = document.createElement('span'); own.innerHTML = slot.icon(name); el.append(own); } });
  }
}
/** A node of the chat, put in a component. Angular never looks in it, and gives it back detached. */
@Directive({ selector: '[aparteMatPlace]' })
export class Place implements OnDestroy {
  readonly aparteMatPlace = input.required<HTMLElement | null>();
  private readonly el = inject(ElementRef).nativeElement as HTMLElement;
  constructor() { effect(() => { const node = this.aparteMatPlace(); if (this.el.firstChild !== node) this.el.replaceChildren(...(node ? [node] : [])); }); }
  ngOnDestroy() { this.el.replaceChildren(); }
}
/** Says when what is lazy has left the page, its exit animation over. */
@Directive({ selector: '[aparteMatGone]' })
export class Gone implements OnDestroy { readonly aparteMatGone = output<void>(); ngOnDestroy() { this.aparteMatGone.emit(); } }
/** A part of this very role, by the name core gave it. */
export const partIn = (el: HTMLElement, part: string) => el.closest('[data-aparte-role]')?.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(part)}"]`) ?? null;
