/**
 * Our kit: our classes on the browser's elements, and an element of our own for the list, because
 * a browser's `<select>` has no search and no folding group. Nothing to mount: no `defineKit()`.
 */
import { escapeAttr, escapeHtml } from '@aparte/core/headless';
import type { AparteKit, Emphasis, RoleProps, Tone } from '@aparte/core/kit';
import type { AparteSelect, AparteSelectChangeDetail } from './select/aparte-select.js';
import type { AparteOptgroup } from './select/aparte-optgroup.js';

/** What names a part of a role in the page: core finds the trigger by it, whatever draws it. */
const PART = 'data-aparte-part';

const join = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');
const tone = (t: Tone): string | false => t !== 'neutral' && `aparte-btn--${t}`;
const LOOK: Record<Emphasis, string> = { quiet: 'aparte-btn--ghost', soft: 'aparte-btn--surface', solid: 'aparte-btn--solid' };
/** The class a message's action has had since 1.0: an app's stylesheet knows it. */
const actionClass = (id: string): string => `aparte-action-${id.startsWith('custom:') ? 'custom' : id.replace('positive', 'pos').replace('negative', 'neg')}`;

/** Attach, a separate Stop, the app's own: the row of the message box gives them their size, not a step of the scale. */
const IN_THE_ROW = '.aparte-caa-button, .aparte-cc-button, .aparte-cact-button';

type SelectProps = RoleProps<HTMLElement>['select'];
function optionsHtml(props: SelectProps, folded: ReadonlySet<string>): string {
    return props.groups.map((g) => {
        const options = g.options.map((o) => {
            const line = o.description ? `<span class="aparte-option__meta">${escapeHtml(o.description)}</span>` : '';
            return `<aparte-option value="${escapeAttr(o.value)}"${o.disabled ? ' disabled' : ''}>${escapeHtml(o.label)}${line}</aparte-option>`;
        }).join('');
        return g.label === null ? options
            : `<aparte-optgroup label="${escapeAttr(g.label)}" data-group="${escapeAttr(g.id)}" collapsible ${g.open && !folded.has(g.id) ? '' : 'collapsed'}>${options}</aparte-optgroup>`;
    }).join('');
}
const drawSelect = (root: HTMLElement, first: SelectProps): { update(props: SelectProps): void; destroy(): void } => {
    let props = first;
    let drawn = '';
    let open = false;
    /** Folded by the person: `open` says a group was opened once, and nobody is told of a fold. */
    const folded = new Set<string>();
    const el = document.createElement('aparte-select') as AparteSelect;
    const label = document.createElement('span');
    label.className = 'aparte-field-label';
    label.setAttribute('aria-hidden', 'true'); // the list says it itself
    const frame = document.createElement('div');
    frame.className = 'aparte-fieldset';
    const draw = (): void => {
        label.textContent = props.label;
        // The name first: the element takes it as it makes its own inside.
        if (el.getAttribute('aria-label') !== props.label) el.setAttribute('aria-label', props.label);
        el.setAttribute('placeholder', props.placeholder);
        el.toggleAttribute('searchable', props.search !== null);
        el.toggleAttribute('disabled', props.disabled);
        const frameless = props.emphasis === 'quiet';
        el.classList.toggle('aparte-select--quiet', frameless);
        // The rows themselves. Their second line alone (a language switch) is written in place:
        // an open list and a typed search survive it.
        const shape = JSON.stringify(props.groups.map((g) => [g.id, g.label, g.options.map((o) => [o.value, o.label, !!o.description, o.disabled])]));
        const box = el.querySelector('.aparte-select-options') ?? el;
        if (shape !== drawn) {
            drawn = shape;
            box.innerHTML = optionsHtml(props, folded);  // safe-text: optionsHtml escapes every value.
            // The label is resolved from the options, so the value is said again over the new ones.
            el.removeAttribute('value');
        } else {
            const lines = props.groups.flatMap((g) => g.options.filter((o) => o.description).map((o) => o.description!));
            const old = box.querySelectorAll('.aparte-option__meta');
            lines.forEach((text, i) => { if (old[i] && old[i]!.textContent !== text) old[i]!.textContent = text; });
        }
        for (const g of props.groups) {
            const group = g.label === null ? null : [...box.querySelectorAll<AparteOptgroup>('aparte-optgroup')].find((x) => x.dataset['group'] === g.id);
            if (group && group.loading !== g.loading) group.loading = g.loading;
        }
        if (props.value) { el.setAttribute('value', props.value); el.value = props.value; } else el.removeAttribute('value');
        // Put in the page once it is written: it makes its own inside from what it finds.
        const parent = props.hideLabel ? root : frame;
        if (el.parentNode !== parent) {
            if (props.hideLabel) { root.append(el); frame.remove(); } else { frame.append(label, el); root.append(frame); }
        }
        name();
    };
    /** The element makes its own inside once it is in the page. */
    const name = (): void => {
        el.querySelector(`.aparte-select-trigger:not([${PART}])`)?.setAttribute(PART, 'trigger');
        const search = el.querySelector<HTMLInputElement>('.aparte-select-search');
        if (search && props.search && search.placeholder !== props.search.placeholder) search.placeholder = props.search.placeholder;
    };
    const watch = new MutationObserver(() => {
        name();
        const now = el.querySelector('.aparte-select-trigger')?.getAttribute('aria-expanded') === 'true';
        if (now !== open) props.onOpenChange((open = now));
    });
    draw();
    draw(); // once more: it is in the page now, and its own inside is there
    watch.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded'] });
    el.addEventListener('aparte-select-change', (e) => props.onValue((e as CustomEvent<AparteSelectChangeDetail>).detail.value));
    el.addEventListener('aparte-optgroup-toggle', (e) => {
        const group = (e.target as HTMLElement).dataset['group'];
        if (group === undefined) return;
        if ((e as CustomEvent<{ collapsed: boolean }>).detail.collapsed) folded.add(group);
        else { folded.delete(group); props.onGroupOpen(group); }
    });
    return { update(next) { props = next; draw(); }, destroy() { watch.disconnect(); el.remove(); frame.remove(); } };
};

/** aparté's look, as a kit: `setupAparteKit()` sets it, or `config.setKit(aparteKit)` once its elements are defined. */
export const aparteKit: AparteKit = {
    contract: 1,
    name: 'aparte',
    roles: {
        button: {
            root: (p, box) => box.closest('aparte-composer-send')
                ? join('aparte-btn aparte-btn--primary aparte-btn--solid aparte-btn--icon aparte-cs-button aparte-send-button',
                    box.closest('[data-act="stop"]') && 'aparte-is-streaming')
                : box.matches(IN_THE_ROW) ? join('aparte-btn', p.iconOnly && 'aparte-btn--icon')
                : join('aparte-btn', LOOK[p.emphasis], tone(p.tone), p.iconOnly && 'aparte-btn--icon', p.size !== 'md' && `aparte-btn--${p.size}`,
                    p.shape === 'round' && (p.iconOnly ? 'aparte-btn--circle' : 'aparte-btn--pill'), p.shape === 'block' && 'aparte-btn--block'),
            label: 'aparte-menu__body', description: 'aparte-menu__description', keys: 'aparte-kbd', badge: 'aparte-tag aparte-tag--sm',
        },
        actions: {
            item: (i, box) => join('aparte-btn aparte-btn--sm', i.iconOnly && 'aparte-btn--icon', i.pressed === null && tone(i.tone),
                box.classList.contains('aparte-action-bar') ? `aparte-action-btn ${actionClass(i.id)}` : 'aparte-btn--ghost'),
        },
        menu: {
            trigger: (_p, box) => join('aparte-btn aparte-btn--icon aparte-btn--sm', !!box.closest('aparte-conversation-list') && 'aparte-conv-item__more'),
            panel: (_p, box) => join('aparte-menu', !!box.closest('aparte-conversation-list') && 'aparte-conv-menu'),
            item: (e) => join('aparte-menu__item', e.kind === 'item' && e.tone === 'danger' && 'aparte-conv-menu__item--danger'),
            body: 'aparte-menu__body', description: 'aparte-menu__description', group: 'aparte-menu__label',
            separator: 'aparte-menu__separator', status: 'aparte-menu__status', chevron: 'aparte-menu__chevron', keys: 'aparte-menu__keys', badge: 'aparte-badge aparte-badge--sm aparte-menu__badge',
        },
        dialog: {
            root: (p) => join('aparte-dialog', p.size !== 'md' && `aparte-dialog--${p.size}`),
            header: 'aparte-dialog__header', title: 'aparte-dialog__title', close: 'aparte-btn aparte-btn--ghost aparte-btn--icon aparte-btn--sm aparte-dialog__close',
            body: 'aparte-dialog__body', footer: 'aparte-dialog__footer',
            action: (a) => join('aparte-btn', LOOK[a.emphasis], tone(a.tone)),
        },
        field: {
            label: 'aparte-field-label', help: 'aparte-field-hint', error: 'aparte-field-error',
            input: (p, box) => join('aparte-field', p.multiline && 'aparte-field--textarea', p.size !== 'md' && `aparte-field--${p.size}`,
                !!box.closest('aparte-conversation-list') && 'aparte-conv-item__input'),
        },
        choice: {
            root: 'aparte-fieldset', label: 'aparte-field-label', error: 'aparte-field-error', body: 'aparte-field-choice__body', description: 'aparte-field-hint', keys: 'aparte-kbd', badge: 'aparte-tag aparte-tag--sm',
            option: (o) => join('aparte-field-choice', o.selected && 'aparte-field-choice--selected', !!o.badge && 'aparte-elic-option--recommended'),
            input: (p) => (p.multiple ? 'aparte-checkbox' : 'aparte-radio'),
        },
        select: { draw: drawSelect },
        tabs: { root: 'aparte-tabs aparte-tabs--underline', tab: 'aparte-tabs__tab' },
    },
};
