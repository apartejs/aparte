/**
 * A kit of your own, to start from, without a framework: three roles, drawn by plain elements. Put your custom elements,
 * or what your library makes, where an arrow is, and keep the rest, which is what the chat counts on. The five other roles
 * are the browser's elements until you write them.
 *
 *     aparteGlobalConfig.setKit(myKit);
 *     console.table(await checkKit(myKit));    what is still missing
 */
import { defineKit, type RoleMount } from '@aparte/core/kit';

let ids = 0;
/** Writes the attributes there is something to say in, and takes the others off. */
function set(el: Element, attributes: Record<string, string | number | boolean | null | undefined>): void {
    for (const [name, value] of Object.entries(attributes)) {
        if (value === null || value === undefined || value === '') el.removeAttribute(name);
        else el.setAttribute(name, String(value));
    }
}
function make<K extends keyof HTMLElementTagNameMap>(tag: K, words = '', id = ''): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    el.textContent = words;
    if (id) el.id = id;
    return el;
}

const button: RoleMount<'button'> = (box, first, slot) => {
    let p = first;
    const id = `my-kit-${++ids}`;
    const el = box.appendChild(make('button')); // ← your button
    el.type = 'button';
    el.dataset['apartePart'] = 'root';
    el.addEventListener('click', () => p.onAct());
    const icon = make('span');
    icon.ariaHidden = 'true';
    let drawn = '';
    const draw = (): void => {
        const alone = p.iconOnly && !!p.icon;
        el.className = `my-button my-button--${p.emphasis} my-button--${p.size} my-button--${p.tone}`;
        el.disabled = p.disabled;
        set(el, {
            title: alone ? p.label : null,
            'aria-label': alone ? p.label : p.description ? [p.label, p.badge].filter(Boolean).join(' ') : null,
            'aria-describedby': p.description && !alone ? id : null,
            'aria-pressed': p.pressed, 'aria-expanded': p.expanded, 'aria-keyshortcuts': p.keys,
        });
        const svg = p.icon ? slot.icon(p.icon) : ''; // yours: a table from the name to it
        // Kept while it is the same: written again between the press and the release, it would lose the click.
        if (svg !== drawn) icon.innerHTML = drawn = svg; // safe-text: the chat's own icon, which is code
        const keys = make('kbd', p.keys ?? '');
        keys.ariaHidden = 'true';
        el.replaceChildren(...[p.icon && icon, ...(alone ? [] : [p.label, p.badge && make('small', ` ${p.badge}`), p.keys && keys, p.description && make('small', p.description, id)])].filter((one): one is string | HTMLElement => !!one));
        slot.ready();
    };
    draw();
    return { update(next) { p = next; draw(); }, destroy: () => el.remove() };
};

const field: RoleMount<'field'> = (box, first, slot) => {
    let p = first;
    const id = `my-kit-${++ids}`;
    const [root, label, help, error] = [box.appendChild(make('div')), make('label'), make('small', '', `${id}h`), make('small', '', `${id}e`)];
    root.className = 'my-field';
    label.htmlFor = id;
    const el = p.multiline ? make('textarea', '', id) : make('input', '', id); // ← your textarea, your input
    el.className = 'my-input';
    el.dataset['apartePart'] = 'input';
    root.append(label, el, help, error);
    el.addEventListener('input', () => p.onValue(el.value));
    el.addEventListener('blur', () => p.onLeave());
    // A key nobody listens to goes on: a dialog around the field closes, a form sends.
    (el as HTMLElement).addEventListener('keydown', (e) => {
        const answer = e.isComposing ? null : e.key === 'Enter' ? p.onEnter : e.key === 'Escape' ? p.onEscape : null;
        if (!answer) return;
        e.preventDefault();
        if (e.key === 'Escape') e.stopPropagation();
        answer();
    });
    const draw = (): void => {
        [label.textContent, label.hidden] = [p.label, p.hideLabel];
        [help.textContent, help.hidden] = [p.help, !p.help];
        [error.textContent, error.hidden] = [p.error, !p.error];
        el.disabled = p.disabled;
        if (el.value !== p.value) el.value = p.value;
        set(el, {
            placeholder: p.placeholder, maxlength: p.maxLength, 'aria-label': p.hideLabel ? p.label : null, 'aria-invalid': p.error ? true : null,
            'aria-describedby': [p.help && `${id}h`, p.error && `${id}e`].filter(Boolean).join(' '),
        });
        slot.ready();
    };
    draw();
    return { update(next) { p = next; draw(); }, destroy: () => root.remove() };
};

const dialog: RoleMount<'dialog'> = (_box, first, slot) => {
    let p = first;
    const id = `my-kit-${++ids}`;
    const el = make('dialog'); // ← your dialog
    const [title, text, content, answers] = [make('h2', '', id), make('p', '', `${id}d`), make('div'), make('div')];
    el.append(title, text, content, answers);
    el.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
        e.preventDefault();
        e.stopPropagation(); // or a dialog of your app around the chat closes on the same press
        p.onOpenChange(false, 'escape');
    });
    const press = (part: string, words: string, act: () => void, more: { className?: string; disabled?: boolean; ariaLabel?: string } = {}): HTMLButtonElement => {
        const one = Object.assign(make('button', words), { type: 'button', ...more }); // ← your button
        one.dataset['apartePart'] = part;
        one.addEventListener('click', act);
        return one;
    };
    const draw = (): void => {
        el.className = `my-dialog my-dialog--${p.size}`;
        set(el, { role: p.kind === 'alert' ? 'alertdialog' : 'dialog', 'aria-labelledby': id, 'aria-describedby': p.description ? `${id}d` : null });
        [title.textContent, text.textContent, text.hidden] = [p.title, p.description, !p.description];
        if (p.open && p.content && p.content.parentNode !== content) content.replaceChildren(p.content);
        answers.replaceChildren(
            ...p.actions.map((a) => press(a.id, a.label, () => p.onAct(a.id), { className: `my-button my-button--${a.emphasis} my-button--${a.tone}`, disabled: a.disabled })),
            ...(p.kind === 'dialog' ? [press('close', '×', () => p.onOpenChange(false, 'close'), { ariaLabel: p.closeLabel })] : []),
        );
        if (p.open && !el.open) {
            slot.layer.append(el); // above the page, in the chat's colours: your dialog goes there too
            el.showModal();
            // A question gives the focus to the answer that changes nothing.
            const safe = p.actions.find((a) => a.safe);
            if (safe) el.querySelector<HTMLElement>(`[data-aparte-part="${CSS.escape(safe.id)}"]`)?.focus();
        } else if (!p.open && el.open) {
            el.close();
            el.remove();
            p.onClosed(); // it has left the page: with an exit animation, say it once that is over
        }
        slot.ready();
    };
    draw();
    return { update(next) { p = next; draw(); }, destroy: () => el.remove() };
};

export const myKit = defineKit({
    contract: 1, // the contract this file was written for: a number, not an import
    name: 'mine',
    roles: { button, field, dialog },
});
