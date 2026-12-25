import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
} from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import type { RoleProps } from '@aparte/core/kit';
import type { RoleView } from '@aparte/angular/kit';
import { Icon, partIn } from './shared';

/** The panels are the chat's. `mat-tab-group` draws its own; the navigation bar only wants one, and throws in development without it. */
@Component({
  selector: 'aparte-mat-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatTabsModule, Icon],
  template: `<nav
      mat-tab-nav-bar
      mat-stretch-tabs="false"
      [tabPanel]="none"
      [attr.aria-label]="props().label"
      (keydown)="follow()"
    >
      @for (t of props().items; track t.id) {
        <button
          mat-tab-link
          type="button"
          [attr.data-aparte-part]="t.id"
          [id]="t.tabId"
          [active]="t.id === props().value"
          [disabled]="t.disabled"
          (click)="props().onValue(t.id)"
        >
          @if (t.done) {
            <aparte-mat-icon name="check" />
          }
          {{ t.label }}
          @if (t.done && props().doneLabel) {
            <span class="cdk-visually-hidden">, {{ props().doneLabel }}</span>
          }
        </button>
      }
    </nav>
    <mat-tab-nav-panel #none hidden />`,
})
export class Tabs implements RoleView<'tabs'> {
  readonly props = input.required<RoleProps<HTMLElement>['tabs']>();
  private readonly host = inject(ElementRef).nativeElement as HTMLElement;
  constructor() {
    afterRenderEffect(() => {
      for (const t of this.props().items) partIn(this.host, t.id)?.setAttribute('aria-controls', t.panelId);
    });
  }
  /** In Material's navigation bar the arrows only move the focus. */
  protected follow() {
    const at = (this.host.getRootNode() as Document | ShadowRoot).activeElement,
      id = at?.getAttribute('data-aparte-part');
    if (id && id !== this.props().value && this.host.contains(at)) this.props().onValue(id);
  }
}
