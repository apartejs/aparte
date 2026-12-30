import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  afterRenderEffect,
  computed,
  forwardRef,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { Platform } from '@angular/cdk/platform';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MATERIAL_ANIMATIONS, type AnimationsConfig } from '@angular/material/core';
import { MatDivider } from '@angular/material/divider';
import { MatMenu, MatMenuModule, MatMenuTrigger, type MenuCloseReason } from '@angular/material/menu';
import type { MenuBody, MenuEntry, Point, RoleProps } from '@aparte/core/kit';
import type { RoleView } from '@aparte/angular/kit';
import { Gone, Icon, partIn } from './shared';

type Line = Exclude<MenuEntry, { kind: 'group' }> | { kind: 'title'; label: string };
const lines = (entries: readonly MenuEntry[]): Line[] =>
  entries.flatMap((e) =>
    e.kind === 'group' ? [{ kind: 'title' as const, label: e.label }, ...lines(e.entries)] : [e],
  );

/** One panel. A `sub` holds another: a panel finds its items by where they are written, so each level is a component. */
@Component({
  selector: 'aparte-mat-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatMenuModule, MatDivider, Icon, Gone, forwardRef(() => Panel)],
  template: `<mat-menu #m="matMenu" [aria-label]="label()" (closed)="why = $event"
    ><ng-template matMenuContent
      ><i aparteMatGone (aparteMatGone)="gone.emit()" hidden></i>
      @if (!entries()) {
        <button mat-menu-item type="button" disabled>{{ loading() }}</button>
      }
      @for (e of shown(); track $any(e).id ?? $index) {
        @switch (e.kind) {
          @case ('separator') {
            <mat-divider />
          }
          @case ('title') {
            <div class="aparte-mat-title">{{ $any(e).label }}</div>
          }
          @case ('sub') {
            <button
              mat-menu-item
              type="button"
              [attr.data-aparte-part]="$any(e).id"
              [matMenuTriggerFor]="p.menu"
            >
              @if ($any(e).icon) {
                <aparte-mat-icon matMenuItemIcon [name]="$any(e).icon" />
              }
              {{ $any(e).label }}
            </button>
            <aparte-mat-panel
              #p
              [entries]="$any(e).entries"
              [label]="$any(e).label"
              [loading]="loading()"
              (act)="act.emit($event)"
            />
          }
          @case ('item') {
            @let i = $any(e);
            <button
              mat-menu-item
              type="button"
              [attr.data-aparte-part]="i.id"
              [class.aparte-mat-danger]="i.tone === 'danger'"
              [disabled]="i.disabled"
              [role]="i.checked === null ? 'menuitem' : 'menuitemcheckbox'"
              [attr.aria-checked]="i.checked"
              [attr.aria-keyshortcuts]="i.keys"
              (click)="$event.stopPropagation(); act.emit(i.id)"
            >
              @if (i.icon || i.checked) {
                <aparte-mat-icon matMenuItemIcon [name]="i.checked ? 'check' : i.icon" />
              }
              {{ i.label }}
              @if (i.description) {
                <small class="aparte-mat-note">{{ i.description }}</small>
              }
              @if (i.keys) {
                <kbd aria-hidden="true" class="aparte-mat-keys">{{ i.keys }}</kbd>
              }
            </button>
          }
        }
      }
    </ng-template></mat-menu
  >`,
})
export class Panel {
  readonly entries = input.required<readonly MenuEntry[] | null>();
  readonly label = input.required<string>();
  readonly loading = input('');
  readonly act = output<string>();
  readonly gone = output<void>();
  @ViewChild(MatMenu, { static: true }) menu!: MatMenu;
  protected readonly shown = computed(() => lines(this.entries() ?? []));
  why: MenuCloseReason = undefined;
}

/**
 * Safari does not always start the exit of a menu, and Material then waits 200 ms for it with the
 * focus still inside: what was typed right after "Rename" went nowhere. There, a menu opens and
 * closes at once.
 */
const atOnceInSafari = (): AnimationsConfig => {
  const app = inject(MATERIAL_ANIMATIONS, { optional: true, skipSelf: true });
  return { ...app, animationsDisabled: app?.animationsDisabled || inject(Platform).WEBKIT };
};

/**
 * A menu core opens and closes. `matMenuTriggerFor` on the real button would open before core answered,
 * so it is on an anchor nobody sees, laid over the button or at the point.
 */
@Component({
  selector: 'aparte-mat-surface',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatMenuModule, Panel],
  providers: [{ provide: MATERIAL_ANIMATIONS, useFactory: atOnceInSafari }],
  template: `<span
      #a
      class="a"
      [matMenuTriggerFor]="p.menu"
      [matMenuTriggerRestoreFocus]="false"
      (menuClosed)="closing()"
    ></span>
    <aparte-mat-panel
      #p
      [entries]="body().entries"
      [label]="label()"
      [loading]="body().loadingLabel"
      (act)="body().onAct($event)"
      (gone)="body().onClosed()"
    />`,
  styles: `
    :host {
      display: contents;
    }
    .a {
      position: fixed;
      pointer-events: none;
      visibility: hidden;
    }
  `,
})
export class Surface {
  readonly body = input.required<MenuBody>();
  readonly label = input.required<string>();
  /** A part of the role, or a point. */ readonly at = input.required<string | Point | null>();
  private readonly host = inject(ElementRef).nativeElement as HTMLElement;
  private readonly anchor = viewChild.required<ElementRef<HTMLElement>>('a');
  private readonly trigger = viewChild.required(MatMenuTrigger);
  private readonly panel = viewChild.required(Panel);
  private shownAt: string | Point | null = null;
  constructor() {
    afterRenderEffect(() => {
      const { open } = this.body(),
        at = this.at(),
        t = this.trigger();
      untracked(() => {
        if (open && !t.menuOpen) {
          this.place();
          t.openMenu();
        } else if (!open && t.menuOpen) t.closeMenu();
        else if (open && at !== this.shownAt) {
          this.place();
          t.updatePosition();
        }
      });
    });
  }
  private place() {
    const at = (this.shownAt = this.at()),
      s = this.anchor().nativeElement.style;
    if (!at) return;
    const r =
      typeof at === 'string'
        ? partIn(this.host, at)?.getBoundingClientRect()
        : { left: at.x, top: at.y, width: 0, height: 0 };
    if (!r) return;
    s.left = s.top = '0px';
    const o = this.anchor().nativeElement.getBoundingClientRect(); // a transformed ancestor moves the origin of `fixed`
    Object.assign(s, {
      left: `${r.left - o.left}px`,
      top: `${r.top - o.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
  }
  protected closing() {
    if (!this.body().open) return; // core closed it
    const { why } = this.panel();
    this.body().onOpenChange(false, why === 'keydown' ? 'escape' : why === 'tab' ? 'other' : 'outside');
    if (this.body().open) this.trigger().openMenu(); // refused: Material closed by itself
  }
}

@Component({
  selector: 'aparte-mat-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconButton, MatButton, Icon, Surface],
  template: `@if (props().trigger; as t) {
      @if (t.iconOnly) {
        <button
          matIconButton
          type="button"
          class="aparte-mat-sm"
          data-aparte-part="trigger"
          aria-haspopup="menu"
          [attr.aria-expanded]="props().open"
          [attr.aria-label]="t.label"
          [disabled]="t.disabled"
          (click)="ask()"
        >
          <aparte-mat-icon [name]="t.icon" />
        </button>
      } @else {
        <button
          matButton
          type="button"
          data-aparte-part="trigger"
          aria-haspopup="menu"
          [attr.aria-expanded]="props().open"
          [disabled]="t.disabled"
          (click)="ask()"
        >
          @if (t.icon) {
            <aparte-mat-icon matButtonIcon [name]="t.icon" />
          }
          {{ t.label }}
        </button>
      }
    }
    <aparte-mat-surface
      [body]="props()"
      [label]="props().label"
      [at]="props().trigger ? 'trigger' : props().at"
    />`,
})
export class Menu implements RoleView<'menu'> {
  readonly props = input.required<RoleProps<HTMLElement>['menu']>();
  protected ask() {
    this.props().onOpenChange(!this.props().open, 'trigger');
  }
}
