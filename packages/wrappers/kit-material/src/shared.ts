import {
  Component,
  Directive,
  ElementRef,
  Injectable,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  ChangeDetectionStrategy,
  type StaticProvider,
} from '@angular/core';
import { Directionality, type Direction } from '@angular/cdk/bidi';
import { OverlayContainer } from '@angular/cdk/overlay';
import { ROLE_SLOT } from '@aparte/angular/kit';
import { PATHS } from './icons';

/** What floats opens in the layer core gives, never in the body. */
@Injectable()
export class LayerContainer extends OverlayContainer {
  private readonly slot = inject(ROLE_SLOT);
  override getContainerElement() {
    const el = super.getContainerElement(),
      { layer } = this.slot;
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
  constructor() {
    super();
    this.valueSignal.set(this.slot.dir);
  }
  override get value(): Direction {
    return this.slot?.dir ?? 'ltr';
  }
}
export const providers: StaticProvider[] = [
  { provide: OverlayContainer, useClass: LayerContainer, deps: [] },
  { provide: Directionality, useClass: SlotDirection, deps: [] },
];

@Component({
  selector: 'aparte-mat-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mat-icon aparte-mat-icon', 'aria-hidden': 'true' },
  template: `@if (path()) {
    <svg viewBox="0 0 24 24" fill="currentColor"><path [attr.d]="path()" /></svg>
  }`,
})
export class Icon {
  readonly name = input<string | null>(null);
  protected readonly path = computed(() => PATHS[this.name() ?? '']);
  constructor() {
    const slot = inject(ROLE_SLOT),
      el = inject(ElementRef).nativeElement as HTMLElement;
    // A name Material has no drawing for: core's own SVG, which is code and not a content of the chat.
    let own: HTMLElement | null = null;
    effect(() => {
      const name = this.name();
      own?.remove();
      own = null;
      if (name && !PATHS[name]) {
        own = document.createElement('span');
        own.innerHTML = slot.icon(name);
        el.append(own);
      }
    });
  }
}
/** A node of the chat, put in a component. Angular never looks in it, and gives it back detached. */
@Directive({ selector: '[aparteMatPlace]' })
export class Place implements OnDestroy {
  readonly aparteMatPlace = input.required<HTMLElement | null>();
  private readonly el = inject(ElementRef).nativeElement as HTMLElement;
  constructor() {
    effect(() => {
      const node = this.aparteMatPlace();
      if (this.el.firstChild !== node) this.el.replaceChildren(...(node ? [node] : []));
    });
  }
  ngOnDestroy() {
    this.el.replaceChildren();
  }
}
/** Says when what is lazy has left the page, its exit animation over. */
@Directive({ selector: '[aparteMatGone]' })
export class Gone implements OnDestroy {
  readonly aparteMatGone = output<void>();
  ngOnDestroy() {
    this.aparteMatGone.emit();
  }
}
/** An Escape that cancels a word being composed is the word's: Safari sends it afterwards, with 229 and no `isComposing`. */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;
/** A part of this very role, by the name core gave it. */
export const partIn = (el: HTMLElement, part: string) =>
  el.closest('[data-aparte-role]')?.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(part)}"]`) ?? // safe-attr: escaped by the browser itself
  null;
