// @vitest-environment jsdom
/**
 * `<aparte-composer-action>` — the generic toolbar button.
 *
 * Published, documented, and at 10% function coverage: its only appearance in the
 * suite was a snapshot of exported names. It is the element a consumer reaches for
 * to put their own button in the composer row, so its whole contract is the event
 * it emits and the disabled states it honours — neither of which was exercised.
 *
 * The `aparte-action-click` detail it dispatches had no declared type at all until
 * the event map was completed; these tests pin the shape that type now describes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '../aparte-composer.js';
import '../aparte-composer-action.js';
import type { AparteComposer } from '../aparte-composer.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { byName, nameOf, nothingLeft, reachable } from '../../../__tests__/role-hooks.js';
import { coreRoot } from '../../../__tests__/read-stylesheet.js';
import { kit, seen, turn } from '../../../roles/__tests__/fake-kit.js';
import type { AparteActionClickEventDetail } from '../aparte-composer-action.js';

const startTurn = (): void => {
    window.dispatchEvent(new CustomEvent('aparte-message-start', {
        detail: { messageId: 'm1', role: 'assistant' },
    }));
};
const endTurn = (): void => {
    window.dispatchEvent(new CustomEvent('aparte-message-done', {
        detail: { messageId: 'm1', role: 'assistant' },
    }));
};

function mount(attrs: Record<string, string> = {}, composerAttrs: Record<string, string> = {}) {
    const composer = document.createElement('aparte-composer') as AparteComposer;
    for (const [k, v] of Object.entries(composerAttrs)) composer.setAttribute(k, v);
    document.body.appendChild(composer);
    const action = document.createElement('aparte-composer-action');
    for (const [k, v] of Object.entries(attrs)) action.setAttribute(k, v);
    composer.appendChild(action);
    return { composer, action, button: reachable(action, 'button')[0] as HTMLButtonElement };
}

afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.setKit(null); vi.restoreAllMocks(); });

describe('aparte-composer-action', () => {
    it('labels the button from the `label` attribute', () => {
        const { button } = mount({ label: 'Attach a file', icon: 'paperclip' });
        expect(nameOf(button)).toBe('Attach a file');
        expect(button.getAttribute('title')).toBe('Attach a file');
        expect(button.type).toBe('button');
    });

    it('escapes a label that would otherwise break out of the attribute', () => {
        // `label` is host-set and often bound to translated text, so it is
        // attacker-reachable in the same sense any app string is. `check:attr-escaping`
        // enforces the escape statically; this proves the runtime result.
        const { action, button } = mount({ label: '" onfocus="alert(1)' });
        expect(nameOf(button)).toBe('" onfocus="alert(1)');
        expect(button.hasAttribute('onfocus')).toBe(false);
        expect(action.querySelectorAll('button')).toHaveLength(1);
    });

    it('emits aparte-action-click with the action id and its composer', () => {
        const { composer, action, button } = mount({ 'action-id': 'attach' });
        const seen: AparteActionClickEventDetail[] = [];
        // Listening on `document` on purpose: the event is declared composed and
        // bubbling, and the map has to type it there too.
        document.addEventListener('aparte-action-click', (e) => seen.push(e.detail));

        button.click();

        expect(seen).toHaveLength(1);
        expect(seen[0]?.actionId).toBe('attach');
        expect(seen[0]?.composer).toBe(composer);
        void action;
    });

    it('reports an empty actionId rather than undefined when the attribute is absent', () => {
        const { button } = mount();
        const seen: AparteActionClickEventDetail[] = [];
        document.addEventListener('aparte-action-click', (e) => seen.push(e.detail));
        button.click();
        expect(seen[0]?.actionId).toBe('');
    });

    it('renders disabled when the composer is disabled', () => {
        const { button } = mount({}, { disabled: '' });
        expect(button.disabled).toBe(true);
    });

    it('disables itself while a turn streams, and re-enables when it ends', () => {
        const { button } = mount();
        expect(button.disabled).toBe(false);
        startTurn();
        expect(button.disabled).toBe(true);
        endTurn();
        expect(button.disabled).toBe(false);
    });

    it('stays disabled after a turn when its own `disabled` attribute is set', () => {
        // The two conditions are OR-ed in the component; a streaming-change must not
        // clear the consumer's own intent.
        const { button } = mount({ disabled: '' });
        expect(button.disabled).toBe(true);
        startTurn();
        endTurn();
        expect(button.disabled).toBe(true);
    });

    it('mounts standalone without a composer instead of throwing', () => {
        const action = document.createElement('aparte-composer-action');
        action.setAttribute('action-id', 'lonely');
        expect(() => document.body.appendChild(action)).not.toThrow();
        const seen: AparteActionClickEventDetail[] = [];
        document.addEventListener('aparte-action-click', (e) => seen.push(e.detail));
        (reachable(action, 'button')[0] as HTMLButtonElement).click();
        // Still emits — with a null composer, which is why the detail type declares
        // that field nullable rather than optional.
        expect(seen[0]?.composer).toBeNull();
    });

    it('does not stack a second button when moved between composers', () => {
        const { action } = mount();
        const second = document.createElement('aparte-composer') as AparteComposer;
        document.body.appendChild(second);
        second.appendChild(action);
        expect(reachable(action, 'button')).toHaveLength(1);
    });

    it('draws an SVG the app wrote as it is, whoever draws the button', () => {
        const icon = '<svg data-mine="1"><path d="M0 0"/></svg>';
        const { action, button } = mount({ icon, label: 'Star' });
        expect(button.querySelector('svg[data-mine]')).toBeTruthy();
        expect(nameOf(button)).toBe('Star');

        aparteGlobalConfig.setKit(kit());
        expect(seen['button']!.box.closest('aparte-composer-action')).toBe(action);
        expect(seen['button']!.slot.icon(seen['button']!.props['icon'])).toBe(icon);
        expect(seen['button']!.props['iconOnly']).toBe(true);
    });

    it('says in words an icon the set does not hold, whoever draws the button', () => {
        const { button } = mount({ icon: 'no-such-icon', label: 'Star' });
        expect(button.textContent).toBe('Star');
        expect(mount({ icon: 'no-such-icon' }).button.textContent).toBe('no-such-icon');

        aparteGlobalConfig.setKit(kit());
        expect(seen['button']!.props).toMatchObject({ icon: null, iconOnly: false });
    });

    it('draws a character given for an icon, and names the button by its label', () => {
        const { button } = mount({ icon: '★', label: 'Star' });
        expect(button.textContent).toBe('★');
        expect(nameOf(button)).toBe('Star');
        expect(mount({ icon: 'a & b "c"', label: 'Star' }).button.textContent, 'as text, not as markup').toBe('a & b "c"');
    });

    it('leaves alone a button the app wrote, and asks for no other', () => {
        const composer = document.createElement('aparte-composer');
        composer.innerHTML = '<aparte-composer-action label="Mine"><button class="aparte-cact-button">Mine</button></aparte-composer-action>';
        document.body.appendChild(composer);
        const own = composer.querySelector('button')!;
        const seenClicks = vi.fn();
        document.addEventListener('aparte-action-click', seenClicks);
        composer.querySelector('aparte-composer-action')!.setAttribute('label', 'Other');
        startTurn();
        own.click();
        document.removeEventListener('aparte-action-click', seenClicks);
        expect(composer.querySelectorAll('button')).toHaveLength(1);
        expect(own.outerHTML).toBe('<button class="aparte-cact-button">Mine</button>');
        expect(composer.querySelector('[data-aparte-role]')).toBeNull();
        expect(seenClicks).not.toHaveBeenCalled();
    });

    it('keeps the focus on the button when its label, its icon or the icon set changes', () => {
        const { action, button } = mount({ icon: 'paperclip', label: 'One' });
        button.focus();
        action.setAttribute('label', 'Two');
        action.setAttribute('icon', 'check');
        aparteGlobalConfig.setLocale({ ...aparteGlobalConfig.getLocale(), send: 'x' } as never);
        expect(document.activeElement).toBe(button);
        expect(nameOf(button)).toBe('Two');
    });

    it('draws its button in a copy of itself: a copied element carries a box with nobody behind it', () => {
        const { composer, action } = mount({ icon: 'check', label: 'Pin', 'action-id': 'pin' });
        const copy = action.cloneNode(true) as HTMLElement;
        composer.append(copy);
        const seenIds: string[] = [];
        copy.addEventListener('aparte-action-click', (e) => seenIds.push(e.detail.actionId));
        byName(copy, 'button', 'Pin').click();
        expect(seenIds).toEqual(['pin']);
    });

    it('gives its role back when it leaves the page', async () => {
        const { action } = mount({ label: 'Pin' });
        action.remove();
        await turn();
        nothingLeft();
    });
});

it('a button the app wrote may wear the look of ours, and stays a button: the place alone has no box', () => {
    const css = readFileSync(join(coreRoot(), 'src/styles/components/composer.css'), 'utf8');
    expect(css).toMatch(/\.aparte-action-button\[data-aparte-role\],\s*\.aparte-cc-button \{\s*display: contents;/);
    expect(css).not.toMatch(/\.aparte-action-button(,[^{]*)? \{[^}]*display: contents/);
});

it('emptied by the page, then moved, it has its button again', async () => {
    const composer = document.body.appendChild(document.createElement('aparte-composer'));
    const el = composer.appendChild(document.createElement('aparte-composer-action'));
    el.replaceChildren();
    composer.prepend(el);
    expect(el.querySelectorAll('button')).toHaveLength(1);
    await turn(150);
    nothingLeft();
});
