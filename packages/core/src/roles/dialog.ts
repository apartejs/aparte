import type { RoleAsk, RoleProps } from './contract.js';
import { button } from './button.js';
import { make, newId, order, put, wear, type Draw, type View } from './native-dom.js';
import { focusIn } from './focus.js';
import { mount, type AnyLive, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { Opening } from './opening.js';
import { fillDialog } from './fill.js';
import { ORIGIN, page, type Placed } from './page.js';
import { PART } from './web.js';

export function nativeDialog(box: HTMLElement, first: RoleProps<HTMLElement>['dialog'], draw: Draw): View<RoleProps<HTMLElement>['dialog']> {
    let props = first;
    let shown = false;
    const w = (part: string, own: string, arg?: unknown): string => wear(draw, 'dialog', part, own, arg, box);
    const el = make('dialog');
    const id = newId();
    const title = make('h2', w('title', 'aparte-n-title'));
    title.id = id;
    const close = make('button');
    const header = make('div', w('header', 'aparte-n-head'));
    const text = make('p', w('description', 'aparte-n-text'));
    text.id = `${id}d`;
    const body = make('div', w('body', 'aparte-n-content'));
    const footer = make('div', w('footer', 'aparte-n-foot'));
    header.append(title, close);
    el.append(header, body, footer);
    const actions = new Map<string, HTMLButtonElement>();
    const paint = (): void => {
        put(el, {
            class: w('root', `aparte-n-dialog aparte-n-dialog--${props.size}`, props), 'aria-labelledby': id,
            'aria-describedby': props.description ? text.id : null, role: props.kind === 'alert' ? 'alertdialog' : null, 'data-aparte-dialog-static': props.kind === 'alert' ? '' : null,
        });
        title.textContent = props.title;
        text.textContent = props.description ?? '';
        button(close, { label: props.closeLabel, icon: 'close', iconOnly: true, disabled: false, pressed: null, menu: null }, draw, w('close', 'aparte-n-btn aparte-n-btn--quiet aparte-n-btn--icon'));
        put(close, { [PART]: 'close' });
        close.hidden = props.kind === 'alert';
        if (props.description) { if (text.parentNode !== body) body.prepend(text); } else text.remove();
        for (const node of [...body.children]) if (node !== text && node !== props.content) node.remove();
        if (props.content && props.content.parentNode !== body) body.append(props.content);
        body.hidden = !props.content && !props.description;
        const ids = new Set(props.actions.map((a) => a.id));
        for (const [key, b] of actions) if (!ids.has(key)) { b.remove(); actions.delete(key); }
        for (const a of props.actions) {
            let b = actions.get(a.id);
            if (!b) { actions.set(a.id, (b = make('button'))); b.setAttribute(PART, a.id); b.addEventListener('click', () => props.onAct(a.id)); }
            button(b, { ...a, icon: null, iconOnly: false, pressed: null, menu: null }, draw, w('action', `aparte-n-btn aparte-n-btn--${a.emphasis}${a.tone !== 'neutral' ? ` aparte-n--${a.tone}` : ''}`, a));
        }
        order(footer, props.actions.map((a) => actions.get(a.id)!));
        footer.hidden = props.actions.length === 0;
    };
    const sync = (): void => {
        if (props.open && !shown) {
            shown = true;
            paint();
            if (!el.isConnected) box.append(el);
            if (typeof el.showModal === 'function' && el.isConnected) { if (!el.open) el.showModal(); } else el.setAttribute('open', '');
            const start = (props.kind === 'dialog' && props.content && focusIn(props.content)) || (props.kind === 'alert' && actions.get(props.actions.find((a) => a.safe)?.id ?? '')) || [...actions.values()].find((b) => !b.disabled) || close;
            start.focus();
        } else if (!props.open && shown) {
            shown = false;
            if (typeof el.close === 'function') el.close(); else el.removeAttribute('open');
            props.content?.remove();
            el.remove();
            props.onClosed();
        }
    };
    // Caught at the key: asked three times, the browser closes a dialog whatever `cancel` says.
    el.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        props.onOpenChange(false, 'escape');
    });
    el.addEventListener('cancel', (e) => { if (e.target === el) { e.preventDefault(); props.onOpenChange(false, 'escape'); } });
    el.addEventListener('click', (e) => { if (e.target === el && props.kind === 'dialog') props.onOpenChange(false, 'outside'); });
    close.addEventListener('click', () => props.onOpenChange(false, 'close'));
    paint();
    sync();
    return {
        update(next) { props = next; paint(); if (!props.open && !shown) props.content?.remove(); sync(); },
        destroy() { if (shown && typeof el.close === 'function') el.close(); props.content?.remove(); el.remove(); },
    };
}

const DIALOG: RoleKind<'dialog'> = {
    role: 'dialog', fill: fillDialog, native: nativeDialog, opens: (p, ask) => [['', p, ask]], stays: (p) => p.kind === 'dialog',
};
/** Its content is ours: roles may live in it, and it comes back off the page each time it closes. */
class DialogRole extends Opening<'dialog'> {
    private content: HTMLElement | null = null;
    private inside(): AnyLive[] {
        const { content } = this;
        return content ? [...content.querySelectorAll('[data-aparte-role]')].flatMap((box) => page.boxes.get(box) ?? []) : [];
    }
    protected override complete(props: RoleProps<HTMLElement>['dialog']): void {
        super.complete(props);
        if (props.content === this.content) return;
        this.release();
        this.content = props.content;
        if (!props.content) return;
        (props.content as Placed)[ORIGIN] = this.box;
        // Asked in it before the dialog was: they know now where they live.
        for (const live of this.inside()) if (live.kitMoved) { live.undraw(); live.draw(); }
    }
    private release(): void {
        this.content?.remove();
        if (this.content) delete (this.content as Placed)[ORIGIN];
        this.content = null;
    }
    protected override away(): void {
        for (const live of this.inside()) live.rest();
        this.content?.remove();
    }
    override undraw(): void {
        for (const live of this.inside()) live.rest();
        super.undraw();
        this.content?.remove();
    }
    override leave(): void { super.leave(); this.release(); }
}
export function mountDialog(box: HTMLElement, ask: RoleAsk<HTMLElement>['dialog'], options: RoleOptions): RoleHandle<'dialog'> {
    return mount(new DialogRole(DIALOG, box, ask, options.owner));
}
