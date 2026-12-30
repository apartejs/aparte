// aparté's chat, drawn with daisyUI 5. The two files are yours to edit: this one and its sheet.
import type { AparteKit, RoleProps } from '@aparte/core';
import './aparte-kit.css';

type Button = Pick<RoleProps<HTMLElement>['button'], 'tone' | 'emphasis'>;

const join = (...classes: (string | false | null | undefined)[]): string => classes.filter(Boolean).join(' ');
// Whole names: Tailwind reads this file for the classes to write.
const SOLID = {
    neutral: 'btn-neutral',
    primary: 'btn-primary',
    success: 'btn-success',
    warning: 'btn-warning',
    danger: 'btn-error',
};
// The theme's own colours are made to be filled: as words they are too pale, so the chat's inks, which come from them.
const TEXT = {
    neutral: '',
    primary: 'text-(--aparte-primary-ink)',
    success: 'text-(--aparte-success-ink)',
    warning: 'text-(--aparte-warning-ink)',
    danger: 'text-(--aparte-error-ink)',
};
const SIZE = { sm: 'btn-sm', md: '', lg: '' };
const DIALOG = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl' };

const button = ({ tone, emphasis }: Button): string =>
    join(
        'btn',
        emphasis === 'solid'
            ? SOLID[tone]
            : emphasis === 'soft'
              ? join(tone !== 'neutral' && 'btn-soft', tone !== 'neutral' && SOLID[tone])
              : join('btn-ghost font-normal', TEXT[tone]),
    );

export const daisyKit: AparteKit = {
    contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
    name: 'daisyui',
    roles: {
        button: {
            root: (b) =>
                join(
                    button(b),
                    SIZE[b.size],
                    b.iconOnly && (b.shape === 'round' ? 'btn-circle' : 'btn-square'),
                    b.shape === 'round' && !b.iconOnly && 'rounded-full',
                    b.shape === 'block' && 'btn-block h-auto min-h-(--size) justify-start py-2 text-start',
                    b.pressed && 'btn-active',
                ),
            label: 'flex min-w-0 flex-1 flex-col',
            description: 'text-sm font-normal opacity-70',
            badge: 'badge badge-neutral badge-sm',
            keys: 'kbd kbd-sm ms-auto',
        },
        actions: {
            root: 'aparte-row',
            item: (i) =>
                join(
                    'btn btn-ghost btn-sm font-normal',
                    i.iconOnly && 'btn-square',
                    i.pressed === null && TEXT[i.tone],
                    i.pressed && 'btn-active',
                ),
        },
        menu: {
            trigger: (m) => join('btn btn-ghost btn-sm', m.trigger?.iconOnly && 'btn-square'),
            panel: 'aparte-menu-box rounded-box border border-base-300 bg-base-100 p-2 text-base-content shadow-lg',
            item: (e) =>
                join('btn btn-ghost btn-sm btn-block justify-start font-normal', e.kind === 'item' && TEXT[e.tone]),
            body: 'flex flex-col text-start',
            description: 'text-xs opacity-70',
            group: 'menu-title',
            separator: 'my-1 border-t border-base-300',
            status: 'px-3 py-1 text-sm opacity-70',
            chevron: 'ms-auto',
            keys: 'kbd kbd-sm ms-auto whitespace-nowrap opacity-70',
        },
        dialog: {
            root: (d) =>
                join(
                    'm-auto w-11/12 rounded-box bg-base-100 p-6 text-base-content shadow-2xl backdrop:bg-black/40',
                    DIALOG[d.size],
                ),
            header: 'flex items-center justify-between gap-2',
            title: 'text-lg font-bold',
            close: 'btn btn-circle btn-ghost btn-sm',
            body: 'py-4',
            footer: 'modal-action',
            action: (a) => button(a),
        },
        field: {
            root: 'fieldset',
            label: 'fieldset-legend',
            help: 'label',
            error: TEXT.danger,
            input: (f) =>
                join(
                    f.multiline ? 'textarea' : 'input',
                    'w-full',
                    f.size === 'sm' && (f.multiline ? 'textarea-sm' : 'input-sm'),
                    f.error && (f.multiline ? 'textarea-error' : 'input-error'),
                ),
        },
        choice: {
            root: 'fieldset',
            label: 'fieldset-legend',
            error: TEXT.danger,
            option: 'flex cursor-pointer items-start gap-3 py-1 text-sm',
            input: (c) =>
                join(
                    c.multiple ? 'checkbox checkbox-primary checkbox-sm' : 'radio radio-primary radio-sm',
                    c.error && (c.multiple ? 'checkbox-error' : 'radio-error'),
                ),
            body: 'flex min-w-0 flex-1 flex-col',
            description: 'opacity-70',
            badge: 'badge badge-neutral badge-sm',
            keys: 'kbd kbd-sm ms-auto',
        },
        select: {
            root: 'fieldset',
            label: 'fieldset-legend',
            input: (s) =>
                join(
                    'select',
                    s.size === 'sm' && 'select-sm',
                    s.emphasis === 'quiet' ? 'select-ghost w-auto' : 'w-full',
                ),
        },
        tabs: {
            root: 'tabs tabs-border',
            tab: (t) => join('tab gap-1', t.selected ? 'tab-active' : 'text-(--aparte-text-muted)'),
        },
    },
};
