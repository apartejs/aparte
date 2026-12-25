import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButton, MatIconButton, type MatButtonAppearance } from '@angular/material/button';
import { _IdGenerator } from '@angular/cdk/a11y';
import { MatTooltip } from '@angular/material/tooltip';
import type { ActionItem, RoleProps } from '@aparte/core/kit';
import { ROLE_SLOT, type RoleView } from '@aparte/angular/kit';
import { Icon, partIn } from './shared';
import { Surface } from './menu';

@Component({
  selector: 'aparte-mat-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIconButton, MatTooltip, Icon],
  template: `@let p = props();
    @if (p.iconOnly && p.icon) {
      <button
        matIconButton
        type="button"
        data-aparte-part="root"
        [class]="look()"
        [matTooltip]="p.label"
        [attr.aria-label]="p.label"
        [attr.aria-pressed]="p.pressed"
        [attr.aria-expanded]="p.expanded"
        [attr.aria-keyshortcuts]="p.keys"
        [disabled]="p.disabled"
        (click)="p.onAct()"
      >
        <aparte-mat-icon [name]="p.icon" />
      </button>
    } @else {
      <button
        [matButton]="kind()"
        type="button"
        data-aparte-part="root"
        [class]="look()"
        [attr.aria-label]="p.description ? p.label + (p.badge ? ' ' + p.badge : '') : null"
        [attr.aria-describedby]="p.description ? id : null"
        [attr.aria-pressed]="p.pressed"
        [attr.aria-expanded]="p.expanded"
        [attr.aria-keyshortcuts]="p.keys"
        [disabled]="p.disabled"
        (click)="p.onAct()"
      >
        @if (p.icon) {
          <aparte-mat-icon matButtonIcon [name]="p.icon" />
        }
        <span class="aparte-mat-words">
          {{ p.label }}
          @if (p.badge) {
            &ngsp;<small class="aparte-mat-badge">{{ p.badge }}</small>
          }
          @if (p.description) {
            <small [id]="id">{{ p.description }}</small>
          }
        </span>
        @if (p.keys) {
          <kbd aria-hidden="true">{{ p.keys }}</kbd>
        }
      </button>
    }`,
})
export class Button implements RoleView<'button'> {
  readonly props = input.required<RoleProps<HTMLElement>['button']>();
  protected readonly id = inject(_IdGenerator).getId('aparte-mat-button-');
  protected readonly kind = computed<MatButtonAppearance>(
    () => (({ quiet: 'text', soft: 'tonal', solid: 'filled' }) as const)[this.props().emphasis],
  );
  protected readonly look = computed(() => {
    const p = this.props();
    return [
      `aparte-mat-${p.size}`,
      `aparte-mat-${p.emphasis}`,
      p.tone === 'danger' && 'aparte-mat-danger',
      p.pressed && 'aparte-mat-on',
      p.description && 'aparte-mat-rich',
      p.shape === 'block' && 'aparte-mat-block',
    ]
      .filter(Boolean)
      .join(' ');
  });
}

@Component({
  selector: 'aparte-mat-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconButton, MatButton, MatTooltip, Icon, Surface],
  template: `<div
      role="toolbar"
      class="aparte-mat-row"
      [attr.aria-label]="props().label"
      (keydown)="key($event)"
    >
      @for (i of props().items; track i.id) {
        @if (i.iconOnly && i.icon) {
          <button
            matIconButton
            type="button"
            [attr.data-aparte-part]="i.id"
            [class]="'aparte-mat-' + props().size"
            [class.aparte-mat-on]="i.pressed"
            [class.aparte-mat-danger]="i.tone === 'danger'"
            [disabled]="i.disabled"
            [tabIndex]="i.id === stop() ? 0 : -1"
            [matTooltip]="i.label"
            [attr.aria-label]="i.label"
            [attr.aria-pressed]="i.pressed"
            [attr.aria-haspopup]="i.menu ? 'menu' : null"
            [attr.aria-expanded]="i.menu ? i.menu.open : null"
            (focus)="last.set(i.id)"
            (click)="act(i)"
          >
            <aparte-mat-icon [name]="i.icon" />
          </button>
        } @else {
          <button
            matButton
            type="button"
            [attr.data-aparte-part]="i.id"
            [class.aparte-mat-on]="i.pressed"
            [class.aparte-mat-danger]="i.tone === 'danger'"
            [disabled]="i.disabled"
            [tabIndex]="i.id === stop() ? 0 : -1"
            [attr.aria-pressed]="i.pressed"
            [attr.aria-haspopup]="i.menu ? 'menu' : null"
            [attr.aria-expanded]="i.menu ? i.menu.open : null"
            (focus)="last.set(i.id)"
            (click)="act(i)"
          >
            @if (i.icon) {
              <aparte-mat-icon matButtonIcon [name]="i.icon" />
            }
            {{ i.label }}
          </button>
        }
      }
    </div>
    @for (i of props().items; track i.id) {
      @if (i.menu) {
        <aparte-mat-surface [body]="i.menu" [label]="i.label" [at]="i.id" />
      }
    }`,
})
export class Actions implements RoleView<'actions'> {
  readonly props = input.required<RoleProps<HTMLElement>['actions']>();
  protected readonly last = signal<string | null>(null);
  protected readonly stop = computed(() => {
    const free = this.props().items.filter((i) => !i.disabled);
    return (free.find((i) => i.id === this.last()) ?? free[0])?.id;
  });
  private readonly host = inject(ElementRef).nativeElement as HTMLElement;
  private readonly slot = inject(ROLE_SLOT);
  protected act(i: ActionItem) {
    if (i.menu) i.menu.onOpenChange(!i.menu.open, 'trigger');
    else this.props().onAct(i.id);
  }
  /** Material has no toolbar with one tab stop: the arrows are ours. */
  protected key(e: KeyboardEvent) {
    const free = this.props().items.filter((i) => !i.disabled),
      at = free.findIndex((i) => i.id === this.last()),
      step = this.slot.dir === 'rtl' ? -1 : 1;
    const to = (
      { ArrowRight: at + step, ArrowLeft: at - step, Home: 0, End: free.length - 1 } as Record<string, number>
    )[e.key];
    if (to === undefined || at < 0) return;
    e.preventDefault();
    partIn(this.host, free[(to + free.length) % free.length]!.id)?.focus();
  }
}
