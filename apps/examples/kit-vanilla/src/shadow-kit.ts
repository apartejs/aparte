/** A kit as a library of web components makes it: its button is in a shadow root, and reads the theme of the app it is in. */
import { defineKit, type AparteKit, type RoleMount } from '@aparte/core/kit';

const button: RoleMount<'button'> = (box, first, slot) => {
    if (!box.closest('[data-app-theme]')) throw new Error('no theme around the button');
    let p = first;
    const host = box.appendChild(document.createElement('div'));
    host.dataset['apartePart'] = 'root';
    const el = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('button'));
    el.type = 'button';
    el.addEventListener('click', () => p.onAct());
    const draw = (): void => {
        el.textContent = p.label;
        el.disabled = p.disabled;
        el.ariaDescription = p.description;
        el.ariaPressed = p.pressed === null ? null : String(p.pressed);
        if (p.keys) el.setAttribute('aria-keyshortcuts', p.keys); else el.removeAttribute('aria-keyshortcuts');
        slot.ready();
    };
    draw();
    return { update(next) { p = next; draw(); }, destroy: () => host.remove() };
};

export const shadowKit: AparteKit = defineKit({ contract: 1, name: 'shadow', roles: { button } });
