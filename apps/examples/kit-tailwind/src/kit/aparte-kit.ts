// aparté's chat, drawn with Tailwind CSS 4 alone. The two files are yours to edit: this one and its sheet.
// The names are whole, so Tailwind finds them here. Another grey or accent: replace `gray` and `indigo`.
import type { AparteKit, RoleProps } from '@aparte/core';

type Button = Pick<RoleProps<HTMLElement>['button'], 'tone' | 'emphasis'>;

const join = (...classes: (string | false | null | undefined)[]): string => classes.filter(Boolean).join(' ');

const FOCUS =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:focus-visible:outline-indigo-400';
const BUTTON = `inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors [--aparte-icon-size:1rem] disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11 ${FOCUS}`;
const SOLID = {
    neutral: 'bg-indigo-600 text-white hover:bg-indigo-700',
    primary: 'bg-indigo-600 text-white hover:bg-indigo-700',
    success: 'bg-green-700 text-white hover:bg-green-800',
    warning: 'bg-amber-400 text-gray-950 hover:bg-amber-500',
    danger: 'bg-red-700 text-white hover:bg-red-800',
};
const WORDS = {
    neutral: 'text-gray-700 dark:text-gray-200',
    primary: 'text-indigo-700 dark:text-indigo-300',
    success: 'text-green-800 dark:text-green-300',
    warning: 'text-amber-800 dark:text-amber-300',
    danger: 'text-red-700 dark:text-red-300',
};
const HOVER = 'hover:bg-gray-100 dark:hover:bg-white/10';
const SOFT = 'border border-gray-300 bg-white shadow-xs dark:border-white/15 dark:bg-white/5';
const PRESSED = 'bg-indigo-50 text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200';
const SIZE = { sm: 'h-8 px-2.5', md: 'h-9 px-3.5', lg: 'h-9 px-4' };
const SQUARE = {
    sm: 'size-8 pointer-coarse:min-w-11',
    md: 'size-9 pointer-coarse:min-w-11',
    lg: 'size-9 pointer-coarse:min-w-11',
};
const DIALOG = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl' };

const button = ({ tone, emphasis }: Button): string =>
    join(BUTTON, emphasis === 'solid' ? SOLID[tone] : join(WORDS[tone], HOVER, emphasis === 'soft' && SOFT));

const LABEL = 'text-sm font-medium text-gray-900 dark:text-gray-100';
const NOTE = 'text-sm font-normal text-gray-600 dark:text-gray-400';
const ERROR = 'text-sm text-red-700 dark:text-red-300';
const BADGE =
    'rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200';
const KEYS = 'ms-auto rounded border border-current/30 px-1.5 font-sans text-xs';
const LINES = 'flex min-w-0 flex-1 flex-col text-start';
const INPUT = `block w-full rounded-md border bg-white text-gray-900 shadow-xs placeholder:text-gray-500 disabled:opacity-50 pointer-coarse:min-h-11 dark:scheme-dark dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-400 ${FOCUS}`;
const EDGE = 'border-gray-300 dark:border-white/15';

const BOX = `mt-0.5 size-4 flex-none cursor-pointer appearance-none border border-gray-500 bg-white checked:border-indigo-600 dark:bg-gray-800 dark:checked:border-indigo-500 forced-colors:appearance-auto ${FOCUS}`;
const DOT = 'rounded-full checked:border-5 dark:checked:bg-white';
const TICK =
    'grid place-content-center rounded-sm checked:bg-indigo-600 checked:before:size-2.5 checked:before:bg-white checked:before:[clip-path:polygon(14%_44%,0_65%,50%_100%,100%_16%,80%_0,43%_62%)] dark:checked:bg-indigo-500 forced-colors:before:hidden';

export const tailwindKit: AparteKit = {
    contract: 1, // the contract this FILE was written for: do not raise it without taking the new file
    name: 'tailwind',
    roles: {
        button: {
            root: (b) =>
                join(
                    button(b),
                    b.pressed && PRESSED,
                    b.shape === 'round' && 'rounded-full',
                    b.iconOnly
                        ? SQUARE[b.size]
                        : b.shape === 'block'
                          ? 'min-h-9 w-full justify-start px-3 py-1.5'
                          : SIZE[b.size],
                ),
            label: LINES,
            description: NOTE,
            badge: BADGE,
            keys: KEYS,
        },
        actions: {
            root: 'flex items-center gap-0.5',
            item: (i) =>
                join(
                    BUTTON,
                    HOVER,
                    i.pressed ? PRESSED : WORDS[i.pressed === null ? i.tone : 'neutral'],
                    i.iconOnly ? SQUARE.sm : SIZE.sm,
                ),
        },
        menu: {
            trigger: (m) =>
                join(button({ tone: 'neutral', emphasis: 'quiet' }), m.trigger?.iconOnly ? SQUARE.sm : SIZE.sm),
            panel: 'flex max-h-[calc(100dvh-1rem)] w-max max-w-80 min-w-44 flex-col overflow-auto rounded-lg border border-gray-200 bg-white p-1 text-sm text-gray-900 shadow-lg dark:border-white/15 dark:bg-gray-800 dark:text-gray-100',
            item: (e) =>
                join(
                    'flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-start [--aparte-icon-size:1rem] hover:bg-gray-100 focus:bg-gray-100 focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-default disabled:opacity-50 aria-checked:after:ms-auto aria-checked:after:content-["✓"] aria-checked:has-[kbd]:after:ms-2 aria-selected:bg-gray-100 pointer-coarse:min-h-11 dark:hover:bg-white/10 dark:focus:bg-white/10 dark:aria-selected:bg-white/10 dark:focus-visible:outline-indigo-400',
                    e.kind === 'item' && WORDS[e.tone],
                ),
            body: LINES,
            description: NOTE,
            group: 'px-2.5 pt-2 pb-1 text-xs font-semibold text-gray-600 dark:text-gray-400',
            separator: 'my-1 border-t border-gray-200 dark:border-white/15',
            status: 'px-2.5 py-1.5 text-gray-600 dark:text-gray-400',
            chevron: 'ms-auto',
            keys: `${KEYS} whitespace-nowrap text-gray-600 dark:text-gray-400`,
        },
        dialog: {
            root: (d) =>
                join(
                    'm-auto w-11/12 rounded-xl bg-white p-6 text-gray-900 shadow-xl backdrop:bg-gray-950/50 dark:bg-gray-800 dark:text-gray-100',
                    DIALOG[d.size],
                ),
            header: 'flex items-center justify-between gap-2',
            title: 'text-base font-semibold',
            close: join(button({ tone: 'neutral', emphasis: 'quiet' }), SQUARE.sm),
            body: 'mt-2 text-sm',
            description: 'text-gray-600 dark:text-gray-300',
            footer: 'mt-6 flex justify-end gap-2',
            action: (a) => join(button(a), SIZE.md),
        },
        field: {
            root: 'flex min-w-0 flex-col gap-1.5',
            label: LABEL,
            help: NOTE,
            error: ERROR,
            input: (f) =>
                join(
                    INPUT,
                    f.error ? 'border-red-600 dark:border-red-400' : EDGE,
                    f.size === 'sm' ? 'px-2.5 py-1 text-sm' : 'px-3 py-1.5 text-sm',
                ),
        },
        choice: {
            root: 'flex min-w-0 flex-col gap-1',
            label: LABEL,
            error: ERROR,
            option: (o) =>
                join(
                    'flex cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 text-sm pointer-coarse:py-3 has-disabled:cursor-default has-disabled:opacity-50',
                    o.selected ? 'bg-indigo-50 dark:bg-indigo-400/20' : HOVER,
                ),
            input: (c) => join(BOX, c.multiple ? TICK : DOT),
            body: 'flex min-w-0 flex-1 flex-col items-start gap-0.5',
            description: NOTE,
            badge: BADGE,
            keys: KEYS,
        },
        select: {
            root: 'flex min-w-0 flex-col gap-1.5',
            label: LABEL,
            input: (s) =>
                s.emphasis === 'quiet'
                    ? `w-auto cursor-pointer rounded-md bg-transparent px-2 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50 pointer-coarse:min-h-11 dark:scheme-dark dark:text-gray-200 dark:hover:bg-white/10 ${FOCUS}`
                    : join(INPUT, EDGE, 'cursor-pointer px-2.5 py-1.5 text-sm'),
        },
        tabs: {
            root: 'flex gap-1 border-b border-gray-200 dark:border-white/15',
            tab: (t) =>
                join(
                    `-mb-px inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium [--aparte-icon-size:1rem] pointer-coarse:min-h-11 disabled:cursor-default disabled:opacity-50 ${FOCUS}`,
                    t.selected
                        ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-300'
                        : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:text-gray-400 dark:hover:border-white/30 dark:hover:text-gray-100',
                ),
        },
    },
};
