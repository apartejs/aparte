/**
 * A kit of your own, to start from: three roles, drawn by plain elements. Put your components where an arrow is and keep
 * the rest, which is what the chat counts on. The five other roles are the browser's elements until you write them.
 *
 *     aparteGlobalConfig.setKit(myKit);
 *     console.table(await checkKit(myKit));    what is still missing
 */
import { ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, inject, input, untracked, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import type { RoleProps } from '@aparte/core/kit';
import { ROLE_SLOT, defineKit, type RoleView } from '@aparte/angular/kit';

let ids = 0;
const nextId = (): string => `my-kit-${++ids}`;

@Component({
  selector: 'my-kit-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // ← your button, or its attribute
  template: `@let p = props();
    <button
      [class]="'my-button my-button--' + p.emphasis + ' my-button--' + p.size + ' my-button--' + p.tone"
      type="button"
      data-aparte-part="root"
      [disabled]="p.disabled"
      [attr.title]="alone() ? p.label : null"
      [attr.aria-label]="alone() ? p.label : p.description ? p.label + (p.badge ? ' ' + p.badge : '') : null"
      [attr.aria-describedby]="p.description && !alone() ? id : null"
      [attr.aria-pressed]="p.pressed"
      [attr.aria-expanded]="p.expanded"
      [attr.aria-keyshortcuts]="p.keys"
      (click)="p.onAct()"
    >
      @if (icon(); as svg) { <span aria-hidden="true" [innerHTML]="svg"></span> }
      @if (!alone()) {
        {{ p.label }}
        @if (p.badge) { <small>{{ p.badge }}</small> }
        @if (p.keys) { <kbd aria-hidden="true">{{ p.keys }}</kbd> }
        @if (p.description) { <small [id]="id">{{ p.description }}</small> }
      }
    </button>`,
})
class MyButton implements RoleView<'button'> {
  readonly props = input.required<RoleProps<HTMLElement>['button']>();
  protected readonly id = nextId();
  protected readonly alone = computed(() => this.props().iconOnly && !!this.props().icon);
  private readonly slot = inject(ROLE_SLOT);
  private readonly sanitizer = inject(DomSanitizer);
  /** The chat's own icon, which is code and not something a model wrote. Yours: a table from the name to your component. */
  private readonly svg = computed(() => { const { icon } = this.props(); return icon ? this.slot.icon(icon) : ''; });
  /** Of its own: read with the props, it would be written again at each of their changes, and a click could be lost under it. */
  protected readonly icon = computed(() => (this.svg() ? this.sanitizer.bypassSecurityTrustHtml(this.svg()) : null));
}

@Component({
  selector: 'my-kit-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@let p = props();
    <div class="my-field">
      @if (!p.hideLabel) { <label [attr.for]="id">{{ p.label }}</label> }
      <!-- ← your textarea, your input -->
      @if (p.multiline) {
        <textarea
          #box
          class="my-input"
          data-aparte-part="input"
          [id]="id"
          [value]="p.value"
          [disabled]="p.disabled"
          [attr.placeholder]="p.placeholder"
          [attr.maxlength]="p.maxLength"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [attr.aria-invalid]="p.error ? true : null"
          [attr.aria-describedby]="described()"
          (input)="p.onValue(box.value)"
          (keydown)="press($event)"
          (blur)="p.onLeave()"
        ></textarea>
      } @else {
        <input
          #box
          type="text"
          class="my-input"
          data-aparte-part="input"
          [id]="id"
          [value]="p.value"
          [disabled]="p.disabled"
          [attr.placeholder]="p.placeholder"
          [attr.maxlength]="p.maxLength"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [attr.aria-invalid]="p.error ? true : null"
          [attr.aria-describedby]="described()"
          (input)="p.onValue(box.value)"
          (keydown)="press($event)"
          (blur)="p.onLeave()"
        />
      }
      @if (p.help) { <small [id]="id + 'h'">{{ p.help }}</small> }
      @if (p.error) { <small [id]="id + 'e'">{{ p.error }}</small> }
    </div>`,
})
class MyField implements RoleView<'field'> {
  readonly props = input.required<RoleProps<HTMLElement>['field']>();
  protected readonly id = nextId();
  protected readonly described = computed(() => {
    const { help, error } = this.props();
    return [help && `${this.id}h`, error && `${this.id}e`].filter(Boolean).join(' ') || null;
  });
  /** A key nobody listens to goes on: a dialog around the field closes, a form sends. */
  protected press(e: KeyboardEvent): void {
    const { onEnter, onEscape } = this.props();
    const answer = e.isComposing ? null : e.key === 'Enter' ? onEnter : e.key === 'Escape' ? onEscape : null;
    if (!answer) return;
    e.preventDefault();
    if (e.key === 'Escape') e.stopPropagation();
    answer();
  }
}

@Component({
  selector: 'my-kit-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // ← your dialog, your buttons
  template: `@let p = props();
    <dialog
      #box
      [class]="'my-dialog my-dialog--' + p.size"
      [attr.role]="p.kind === 'alert' ? 'alertdialog' : 'dialog'"
      [attr.aria-labelledby]="id"
      [attr.aria-describedby]="p.description ? id + 'd' : null"
      (keydown.escape)="leave($event)"
    >
      <h2 [id]="id">{{ p.title }}</h2>
      @if (p.description) { <p [id]="id + 'd'">{{ p.description }}</p> }
      <div #content></div>
      @for (a of p.actions; track a.id) {
        <button
          [class]="'my-button my-button--' + a.emphasis + ' my-button--' + a.tone"
          type="button"
          [attr.data-aparte-part]="a.id"
          [disabled]="a.disabled"
          (click)="p.onAct(a.id)"
        >{{ a.label }}</button>
      }
      @if (p.kind === 'dialog') {
        <button type="button" data-aparte-part="close" [attr.aria-label]="p.closeLabel" (click)="p.onOpenChange(false, 'close')">×</button>
      }
    </dialog>`,
})
class MyDialog implements RoleView<'dialog'> {
  readonly props = input.required<RoleProps<HTMLElement>['dialog']>();
  protected readonly id = nextId();
  private readonly slot = inject(ROLE_SLOT);
  private readonly box = viewChild.required<ElementRef<HTMLDialogElement>>('box');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  constructor() {
    afterRenderEffect(() => {
      const { open, content, actions, onClosed } = this.props(), box = this.box().nativeElement;
      if (content && open && content.parentNode !== this.content().nativeElement) this.content().nativeElement.replaceChildren(content);
      untracked(() => {
        if (open && !box.open) {
          this.slot.layer.append(box); // above the page, in the chat's colours: your dialog goes there too
          box.showModal();
          // A question gives the focus to the answer that changes nothing.
          const safe = actions.find((a) => a.safe);
          if (safe) box.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus();
        } else if (!open && box.open) {
          box.close();
          onClosed(); // it has left the page: with an exit animation, say it once that is over
        }
      });
    });
  }
  protected leave(e: Event): void {
    if (e.defaultPrevented || (e as KeyboardEvent).isComposing) return;
    e.preventDefault();
    e.stopPropagation(); // or a dialog of your app around the chat closes on the same press
    this.props().onOpenChange(false, 'escape');
  }
}

export const myKit = defineKit({
  contract: 1, // the contract this file was written for: a number, not an import
  name: 'mine',
  roles: { button: { component: MyButton }, field: { component: MyField }, dialog: { component: MyDialog } },
});
