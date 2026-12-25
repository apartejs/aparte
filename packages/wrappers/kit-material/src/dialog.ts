import {
  ChangeDetectionStrategy,
  Component,
  TemplateRef,
  ViewContainerRef,
  afterRenderEffect,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { _IdGenerator } from '@angular/cdk/a11y';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog, MatDialogModule, type MatDialogRef } from '@angular/material/dialog';
import type { RoleProps } from '@aparte/core/kit';
import { ROLE_SLOT, type RoleView } from '@aparte/angular/kit';
import { composing, Icon, Place } from './shared';

@Component({
  selector: 'aparte-mat-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatDialogModule, MatButton, MatIconButton, Icon, Place],
  template: `<ng-template #t>
    @let p = props();
    <h2 mat-dialog-title>{{ p.title }}</h2>
    <mat-dialog-content>
      @if (p.description) {
        <p [id]="id">{{ p.description }}</p>
      }
      <div [aparteMatPlace]="p.content"></div>
    </mat-dialog-content>
    @if (p.actions.length) {
      <mat-dialog-actions align="end">
        @for (a of p.actions; track a.id) {
          <button
            [matButton]="a.emphasis === 'solid' ? 'filled' : 'text'"
            type="button"
            [attr.data-aparte-part]="a.id"
            [class.aparte-mat-solid]="a.emphasis === 'solid'"
            [class.aparte-mat-danger]="a.tone === 'danger'"
            [disabled]="a.disabled"
            (click)="p.onAct(a.id)"
          >
            {{ a.label }}
          </button>
        }
      </mat-dialog-actions>
    }
    @if (p.kind === 'dialog') {
      <button
        matIconButton
        type="button"
        class="aparte-mat-close"
        data-aparte-part="close"
        [attr.aria-label]="p.closeLabel"
        (click)="p.onOpenChange(false, 'close')"
      >
        <aparte-mat-icon name="close" />
      </button>
    }
  </ng-template>`,
})
export class DialogRole implements RoleView<'dialog'> {
  readonly props = input.required<RoleProps<HTMLElement>['dialog']>();
  protected readonly id = inject(_IdGenerator).getId('aparte-mat-text-');
  private readonly template = viewChild.required<TemplateRef<unknown>>('t');
  private shown: MatDialogRef<unknown> | null = null;
  constructor() {
    const service = inject(MatDialog),
      slot = inject(ROLE_SLOT),
      viewContainerRef = inject(ViewContainerRef);
    const open = () => {
      const { kind, description, size, actions } = this.props(),
        safe = kind === 'alert' && actions.find((a) => a.safe);
      const ref = (this.shown = service.open(this.template(), {
        viewContainerRef,
        disableClose: true,
        restoreFocus: false,
        autoFocus: safe ? `[data-aparte-part="${CSS.escape(safe.id)}"]` : 'first-tabbable', // safe-attr: escaped by the browser itself
        role: kind === 'alert' ? 'alertdialog' : 'dialog',
        ariaModal: true,
        ariaDescribedBy: description ? this.id : null,
        width: { sm: '320px', md: '480px', lg: '800px' }[size],
        maxWidth: 'calc(100vw - 32px)',
      }));
      // A press on the veil takes no focus: the CDK gives it back a drawing later, and a key pressed meanwhile is the page's.
      Array.from(slot.layer.querySelectorAll('.cdk-overlay-backdrop')).at(-1)?.addEventListener('mousedown', (e) => e.preventDefault());
      ref.backdropClick().subscribe(() => {
        if (this.props().kind === 'dialog') this.props().onOpenChange(false, 'outside');
      });
      ref.keydownEvents().subscribe((e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && !composing(e)) {
          e.preventDefault();
          this.props().onOpenChange(false, 'escape');
        }
      });
      ref.afterClosed().subscribe(() => {
        if (!this.shown) this.props().onClosed();
      });
    };
    afterRenderEffect(() => {
      const want = this.props().open;
      untracked(() => {
        if (want && !this.shown) open();
        else if (!want && this.shown) {
          const ref = this.shown;
          this.shown = null;
          ref.close();
        }
      });
    });
  }
}
/** `MatDialog` made again here: the app's own opens in the body. */
export const dialog = {
  component: DialogRole,
  providers: [
    { provide: Dialog, useClass: Dialog, deps: [] },
    { provide: MatDialog, useClass: MatDialog, deps: [] },
  ],
};
