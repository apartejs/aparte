import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { _IdGenerator } from '@angular/cdk/a11y';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { MatCheckbox, type MatCheckboxChange } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatRadioModule, type MatRadioChange } from '@angular/material/radio';
import { MatSelect, MatSelectModule, type MatSelectChange } from '@angular/material/select';
import { filterGroups, type RoleProps } from '@aparte/core/kit';
import type { RoleView } from '@aparte/angular/kit';
import { composing } from './shared';

@Component({
  selector: 'aparte-mat-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatInput, CdkTextareaAutosize],
  template: `@let p = props(); <mat-form-field
      appearance="outline"
      subscriptSizing="dynamic"
      [class]="'aparte-mat-field aparte-mat-' + p.size"
    >
      @if (!p.hideLabel) {
        <mat-label>{{ p.label }}</mat-label>
      }
      @if (p.multiline) {
        <textarea
          #i
          matInput
          cdkTextareaAutosize
          data-aparte-part="input"
          [errorStateMatcher]="wrong"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [placeholder]="p.placeholder ?? ''"
          [attr.maxlength]="p.maxLength"
          [disabled]="p.disabled"
          (input)="p.onValue(i.value)"
          (keydown.control.enter)="enter($event)"
          (keydown.meta.enter)="enter($event)"
          (keydown.escape)="escape($event)"
          (blur)="p.onLeave()"
        ></textarea>
      } @else {
        <input
          #i
          matInput
          data-aparte-part="input"
          type="text"
          [errorStateMatcher]="wrong"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [placeholder]="p.placeholder ?? ''"
          [attr.maxlength]="p.maxLength"
          [disabled]="p.disabled"
          (input)="p.onValue(i.value)"
          (keydown.enter)="enter($event)"
          (keydown.escape)="escape($event)"
          (blur)="p.onLeave()"
        />
      }
      @if (p.help) {
        <mat-hint>{{ p.help }}</mat-hint>
      }
      @if (p.error) {
        <mat-error>{{ p.error }}</mat-error>
      }
    </mat-form-field>`,
})
export class Field implements RoleView<'field'> {
  /** Nobody listens: the key goes on, and a form sends. */
  protected enter(e: Event) {
    const { onEnter } = this.props();
    if (onEnter && !(e as KeyboardEvent).isComposing) {
      e.preventDefault();
      onEnter();
    }
  }
  protected escape(e: Event) {
    const { onEscape } = this.props();
    if (onEscape && !(e as KeyboardEvent).isComposing) {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
    }
  }
  readonly props = input.required<RoleProps<HTMLElement>['field']>();
  private readonly field = viewChild(MatInput);
  /** Material's errors are those of Angular forms: here it is a value core gives. */
  protected readonly wrong = { isErrorState: () => !!this.props().error };
  constructor() {
    effect(() => {
      const { value } = this.props(),
        f = this.field();
      if (!f) return;
      if (f.value !== value) f.value = value;
      f.updateErrorState();
    });
  }
}

@Component({
  selector: 'aparte-mat-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatCheckbox, MatRadioModule],
  template: `@let p = props();
    <div class="aparte-mat-choice">
      @if (!p.hideLabel) {
        <span [id]="id">{{ p.label }}</span>
      }
      @if (p.multiple) {
        <div
          role="group"
          [attr.aria-labelledby]="p.hideLabel ? null : id"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [attr.aria-describedby]="p.error ? id + 'e' : null"
        >
          @for (o of p.options; track o.value) {
            <mat-checkbox
              [attr.data-aparte-part]="o.value"
              [attr.aria-keyshortcuts]="o.keys"
              [checked]="p.value.includes(o.value)"
              [disabled]="p.disabled || o.disabled"
              (change)="many(o.value, $event)"
              >{{ o.label }}
              @if (o.badge) {
                &ngsp;<small class="aparte-mat-badge">{{ o.badge }}</small>
              }
              @if (o.keys) {
                <kbd aria-hidden="true">{{ o.keys }}</kbd>
              }
              @if (o.description) {
                <small>{{ o.description }}</small>
              }
            </mat-checkbox>
          }
        </div>
      } @else {
        <mat-radio-group
          [attr.aria-labelledby]="p.hideLabel ? null : id"
          [attr.aria-label]="p.hideLabel ? p.label : null"
          [attr.aria-invalid]="p.error ? true : null"
          [attr.aria-describedby]="p.error ? id + 'e' : null"
          [value]="p.value[0] ?? null"
          [disabled]="p.disabled"
          (change)="one($event)"
        >
          @for (o of p.options; track o.value) {
            <mat-radio-button
              [attr.data-aparte-part]="o.value"
              [attr.aria-keyshortcuts]="o.keys"
              [value]="o.value"
              [disabled]="o.disabled"
              >{{ o.label }}
              @if (o.badge) {
                &ngsp;<small class="aparte-mat-badge">{{ o.badge }}</small>
              }
              @if (o.keys) {
                <kbd aria-hidden="true">{{ o.keys }}</kbd>
              }
              @if (o.description) {
                <small>{{ o.description }}</small>
              }
            </mat-radio-button>
          }
        </mat-radio-group>
      }
      @if (p.error) {
        <small class="aparte-mat-error" [id]="id + 'e'">{{ p.error }}</small>
      }
    </div>`,
})
export class Choice implements RoleView<'choice'> {
  readonly props = input.required<RoleProps<HTMLElement>['choice']>();
  protected readonly id = inject(_IdGenerator).getId('aparte-mat-choice-');
  // Angular does not write a value that did not change: after each request, core's value is put back by hand.
  protected many(value: string, e: MatCheckboxChange) {
    const p = this.props();
    p.onValue(p.options.map((o) => o.value).filter((v) => (v === value ? e.checked : p.value.includes(v))));
    e.source.checked = this.props().value.includes(value);
  }
  protected one(e: MatRadioChange) {
    this.props().onValue([e.value]);
    e.source.radioGroup.value = this.props().value[0] ?? null;
  }
}

@Component({
  selector: 'aparte-mat-select',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatFormFieldModule, MatSelectModule],
  template: `@let p = props(); <mat-form-field
      appearance="outline"
      subscriptSizing="dynamic"
      floatLabel="always"
      [class]="'aparte-mat-field aparte-mat-' + p.size"
      [class.aparte-mat-bare]="p.hideLabel"
      [class.aparte-mat-quiet]="p.emphasis === 'quiet'"
    >
      @if (!p.hideLabel) {
        <mat-label>{{ p.label }}</mat-label>
      }
      <mat-select
        #s
        data-aparte-part="trigger"
        panelWidth=""
        panelClass="aparte-mat-list"
        [aria-label]="p.hideLabel ? p.label : ''"
        [placeholder]="label() || p.placeholder"
        [value]="p.value"
        [disabled]="p.disabled"
        (openedChange)="opened($event)"
        (selectionChange)="pick($event)"
      >
        <mat-select-trigger>{{ label() }}</mat-select-trigger>
        @if (p.search) {
          <input
            #q
            class="aparte-mat-search"
            type="text"
            autocomplete="off"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            [attr.aria-controls]="s.id + '-found'"
            [attr.aria-activedescendant]="s._getAriaActiveDescendant()"
            [attr.aria-label]="p.search.placeholder"
            [placeholder]="p.search.placeholder"
            (input)="query.set(q.value); first()"
            (keydown)="typed($event)"
          />
        }
        <div
          [id]="s.id + '-found'"
          [attr.role]="p.search ? 'listbox' : 'presentation'"
          [attr.aria-label]="p.search ? p.label : null"
        >
          @for (g of groups(); track g.id) {
            @if (g.label) {
              <mat-optgroup [label]="g.label" [attr.aria-busy]="g.loading || null">
                @for (o of g.options; track o.value) {
                  <mat-option [value]="o.value" [disabled]="o.disabled"
                    >{{ o.label }}
                    @if (o.description) {
                      <small class="aparte-mat-note">{{ o.description }}</small>
                    }
                  </mat-option>
                }
                @if (g.loading) {
                  <div class="aparte-mat-title">{{ p.loadingLabel }}</div>
                }
              </mat-optgroup>
            } @else {
              @for (o of g.options; track o.value) {
                <mat-option [value]="o.value" [disabled]="o.disabled"
                  >{{ o.label }}
                  @if (o.description) {
                    <small class="aparte-mat-note">{{ o.description }}</small>
                  }
                </mat-option>
              }
              @if (g.loading) {
                <div class="aparte-mat-title">{{ p.loadingLabel }}</div>
              }
            }
          }
        </div>
        @if (!groups().length) {
          <div class="aparte-mat-title" role="status">{{ p.search?.empty }}</div>
        }
      </mat-select></mat-form-field
    >`,
})
export class Select implements RoleView<'select'> {
  readonly props = input.required<RoleProps<HTMLElement>['select']>();
  protected readonly query = signal('');
  protected readonly groups = computed(() =>
    this.query().trim() ? filterGroups(this.props().groups, this.query()) : this.props().groups,
  );
  protected readonly label = computed(
    () =>
      this.props()
        .groups.flatMap((g) => g.options)
        .find((o) => o.value === this.props().value)?.label ?? '',
  );
  private readonly injector = inject(Injector);
  private readonly list = viewChild.required(MatSelect);
  private readonly box = viewChild<{ nativeElement: HTMLInputElement }>('q');
  protected opened(open: boolean) {
    if (open) {
      for (const g of this.props().groups) if (!g.open) this.props().onGroupOpen(g.id);
      this.soon(() => {
        const q = this.box()?.nativeElement;
        if (!q) return;
        const { nativeElement: panel } = this.list().panel;
        panel.setAttribute('role', 'group');
        panel.removeAttribute('aria-multiselectable');
        q.focus();
      });
    } else {
      this.query.set('');
      this.list().focus();
    }
    this.props().onOpenChange(open);
  }
  protected pick(e: MatSelectChange) {
    this.props().onValue(e.value);
    e.source.value = this.props().value;
  }
  /** Drawn first: the panel comes a turn later, and the options a search leaves another one. */
  private soon(write: () => void) {
    afterNextRender({ write }, { injector: this.injector });
  }
  protected first() {
    this.soon(() => this.list()._keyManager.setFirstItemActive());
  }
  /** Material has no search in its select, and opens inside it: a key would be read by the panel, then by the select around it. */
  protected typed(e: KeyboardEvent) {
    e.stopPropagation();
    if (composing(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.list().close();
    } else if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].includes(e.key)) this.list()._handleKeydown(e);
  }
}
