// aparté's chat, drawn with Bootstrap 5. These files are yours to edit: this one, its sheet, and the icons.
import type { AparteKit, RoleProps } from '@aparte/core';
import './aparte-kit.css';

type Button = Pick<RoleProps<HTMLElement>['button'], 'tone' | 'emphasis'>;

const join = (...classes: (string | false | null | undefined)[]): string => classes.filter(Boolean).join(' ');
const SOLID = {
    neutral: 'btn-primary',
    primary: 'btn-primary',
    success: 'btn-success',
    warning: 'btn-warning',
    danger: 'btn-danger',
};
const SOFT = {
    neutral: 'aparte-bs-soft',
    primary: 'btn-outline-primary',
    success: 'btn-outline-success',
    warning: 'btn-outline-warning',
    danger: 'btn-outline-danger',
};
const SIZE = { sm: 'btn-sm', md: '', lg: 'btn-lg' };

/** `aparte-bs-*` is in the sheet beside this file: what Bootstrap has no class for. */
const button = ({ tone, emphasis }: Button): string =>
    join(
        'btn aparte-bs-btn',
        emphasis === 'solid'
            ? SOLID[tone]
            : emphasis === 'soft'
              ? SOFT[tone]
              : join('aparte-bs-quiet', tone !== 'neutral' && `aparte-bs-quiet-${tone}`),
    );

export const bootstrapKit: AparteKit = {
    contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
    name: 'bootstrap',
    roles: {
        button: {
            root: (b) =>
                join(
                    button(b),
                    SIZE[b.size],
                    b.iconOnly && 'aparte-bs-icon',
                    b.shape === 'round' && 'rounded-pill',
                    b.shape === 'block' && 'aparte-bs-block',
                    b.pressed && 'active',
                ),
            label: 'aparte-bs-lines',
            description: 'aparte-bs-note',
            badge: 'badge text-bg-secondary',
            keys: 'aparte-bs-keys',
        },
        actions: {
            root: 'aparte-bs-row',
            item: (i) =>
                join(
                    button({ tone: i.pressed === null ? i.tone : 'neutral', emphasis: 'quiet' }),
                    'btn-sm',
                    i.iconOnly && 'aparte-bs-icon',
                    i.pressed && 'active',
                ),
        },
        menu: {
            trigger: (m) =>
                join(button({ tone: 'neutral', emphasis: 'quiet' }), 'btn-sm', m.trigger?.iconOnly && 'aparte-bs-icon'),
            // Not `dropdown-menu`: Bootstrap's script answers the keys of whatever wears it, and looks for its own toggle.
            panel: 'aparte-bs-menu',
            item: (e) =>
                join(
                    'dropdown-item aparte-bs-item',
                    e.kind === 'item' && e.tone === 'danger' && 'aparte-bs-item-danger',
                ),
            body: 'aparte-bs-lines',
            description: 'aparte-bs-note',
            group: 'dropdown-header',
            separator: 'dropdown-divider',
            status: 'dropdown-item-text aparte-bs-note',
            chevron: 'aparte-bs-chevron',
            keys: 'aparte-bs-keys',
        },
        dialog: {
            root: (d) => join('modal modal-content aparte-bs-modal', d.size !== 'md' && `modal-${d.size}`),
            header: 'modal-header',
            title: 'modal-title fs-5',
            close: 'btn-close aparte-bs-close',
            body: 'modal-body',
            description: 'mb-0',
            footer: 'modal-footer',
            action: (a) =>
                a.emphasis === 'soft' && a.tone === 'neutral' ? 'btn btn-secondary aparte-bs-btn' : button(a),
        },
        field: {
            root: 'aparte-bs-field',
            label: 'form-label',
            help: 'form-text',
            error: 'invalid-feedback',
            input: (f) => join('form-control', f.size !== 'md' && `form-control-${f.size}`, f.error && 'is-invalid'),
        },
        choice: {
            root: 'aparte-bs-field',
            label: 'form-label',
            error: 'invalid-feedback d-block',
            option: 'form-check aparte-bs-check',
            input: (c) => join('form-check-input', c.error && 'is-invalid'),
            body: 'form-check-label aparte-bs-lines',
            description: 'aparte-bs-note',
            badge: 'badge text-bg-secondary',
            keys: 'aparte-bs-keys',
        },
        select: {
            root: 'aparte-bs-field',
            label: 'form-label',
            input: (s) =>
                join(
                    'form-select',
                    s.size !== 'md' && `form-select-${s.size}`,
                    s.emphasis === 'quiet' && 'aparte-bs-select-quiet',
                ),
        },
        tabs: { root: 'nav nav-underline', tab: (t) => join('nav-link d-inline-flex align-items-center gap-1', t.selected && 'active') },
    },
};
