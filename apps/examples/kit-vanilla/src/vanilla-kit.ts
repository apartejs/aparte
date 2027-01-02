/**
 * A kit of components with no framework: what a bridge to a UI library does, written by hand.
 * Each role is drawn a turn later (as React or Vue would) and what floats goes into `slot.layer`.
 * It is deliberately plain, and it is the reference of the conformance suite.
 *
 * `vanillaKit('<fault>')` makes it commit ONE fault, so that the suite can be shown to see it.
 */
import { defineKit, type AparteKit, type RoleMount, type RoleProps, type RoleSlot } from '@aparte/core/kit';

export const FAULT_NAMES = [
    'no-ready', 'no-part', 'deaf', 'leaves-everything', 'no-name', 'acts-twice', 'no-onclosed', 'loses-focus',
    'escape-leaks', 'outside-layer', 'keeps-removed', 'no-tab-stop', 'no-way-in', 'no-rtl', 'drops-focus', 'closes-itself',
    'hardcoded-text', 'duplicate-ids', 'ignores-ime', 'no-invalid', 'forces-value', 'no-filter', 'silent-groups',
    'clock-exit', 'falls', 'nameless-at-a-point', 'swallows-enter', 'searches-the-choice', 'silent-done', 'silent-choice', 'veil-takes-focus', 'half-a-line',
] as const;
export type Fault = (typeof FAULT_NAMES)[number];

type Props = RoleProps<HTMLElement>;
type Role = keyof Props;
type MenuProps = Props['menu'];
type SelectProps = Props['select'];
type MenuBody = NonNullable<Props['actions']['items'][number]['menu']> & { label: string };
type Entry = NonNullable<MenuBody['entries']>[number];
type Attributes = Record<string, string | boolean | null | undefined>;
type Child = Node | string | null | false | undefined;
type ButtonLook = { label: string; icon: string | null; iconOnly: boolean; pressed?: boolean | null; disabled?: boolean };

/** The keys of a word being composed are the word's: Safari sends its Escape afterwards, with 229 and no `isComposing`. */
const composing = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (value !== null && value !== undefined && value !== false) el.setAttribute(name, value === true ? '' : value);
    }
    el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
    return el;
}

const focused = (): HTMLElement | null => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active as HTMLElement | null;
};

let lastId = 0;
const nextId = (): string => `kv${++lastId}`;

/** An exit is a CSS animation that is waited for, never a clock: core cuts it short after a pick. */
const leave = (el: HTMLElement, done: () => void): void => {
    el.classList.add('kv-out');
    void Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(done);
};

interface View<P> {
    /** Fills `box` with what `props` say; `first` on the first paint. */
    draw(props: P, first: boolean): void;
    end?(): void;
}

export function vanillaKit(fault: Fault | null = null): AparteKit {
    const is = (name: Fault): boolean => fault === name;
    const PART = is('no-part') ? 'data-nothing' : 'data-aparte-part';

    /** The protocol of a role, around a view: one paint per turn, then `ready()`. */
    function component<R extends Role>(setup: (box: HTMLElement, slot: RoleSlot, get: () => Props[R]) => View<Props[R]>): RoleMount<R> {
        return (box, firstProps, slot) => {
            if (is('falls')) throw new Error('this kit never draws');
            let props = firstProps;
            let alive = true;
            let queued = false;
            let first = true;
            const view = setup(box, slot, () => props);
            const paint = (): void => {
                queued = false;
                if (!alive) return;
                view.draw(props, first);
                first = false;
                if (!is('no-ready')) slot.ready();
            };
            const soon = (): void => {
                if (queued) return;
                queued = true;
                setTimeout(paint, 0);
            };
            soon();
            return {
                update(next) {
                    props = next;
                    if (!is('deaf')) soon();
                },
                destroy() {
                    alive = false;
                    if (is('leaves-everything')) return;
                    view.end?.();
                    box.replaceChildren();
                },
            };
        };
    }

    const face = (slot: RoleSlot, p: ButtonLook): DocumentFragment => {
        const content = document.createDocumentFragment();
        if (p.icon) {
            const icon = h('span', { 'aria-hidden': 'true' });
            icon.innerHTML = slot.icon(p.icon); // safe-text: core's own SVG for a registered name
            content.append(icon);
        }
        if (!p.iconOnly || !p.icon) content.append(h('span', {}, p.label));
        return content;
    };

    const button = (slot: RoleSlot, p: ButtonLook, part: string, act: () => void, more: Attributes = {}): HTMLButtonElement => {
        const el = h('button', {
            type: 'button', class: 'kv-btn', [PART]: part,
            'aria-label': p.iconOnly && p.icon && !is('no-name') ? p.label : null,
            title: p.iconOnly ? p.label : null,
            'aria-pressed': p.pressed === null || p.pressed === undefined ? null : String(p.pressed),
            ...more,
        }, face(slot, p));
        el.disabled = !!p.disabled;
        el.addEventListener('click', act);
        return el;
    };

    /** A menu in the layer, anchored to an element or to a point. */
    function popup(slot: RoleSlot, getBody: () => MenuBody | null, getAnchor: () => { el?: HTMLElement | null; at?: MenuProps['at'] }) {
        let panel: HTMLDivElement | null = null;
        let subMenu: string | null = null;
        const close = (cause: Parameters<MenuBody['onOpenChange']>[1]): void => getBody()?.onOpenChange(false, cause);
        const outside = (e: Event): void => {
            const target = e.composedPath()[0] as Node;
            if (panel && !panel.contains(target) && !getAnchor().el?.contains(target)) close('outside');
        };
        const find = (list: readonly Entry[], id: string): Extract<Entry, { kind: 'sub' }> | undefined => {
            for (const e of list) {
                if (e.kind === 'sub' && e.id === id) return e;
                const inner = e.kind === 'group' || e.kind === 'sub' ? find(e.entries, id) : undefined;
                if (inner) return inner;
            }
            return undefined;
        };
        const entries = (list: readonly Entry[]): HTMLElement[] => list.flatMap((e): HTMLElement[] => {
            if (e.kind === 'separator') return [h('hr', { role: 'separator' })];
            if (e.kind === 'group') return [h('div', { class: 'kv-group' }, e.label), ...entries(e.entries)];
            const checked = e.kind === 'item' ? e.checked : null;
            const el = h('button', {
                type: 'button', class: 'kv-item', tabindex: '-1', [PART]: e.id,
                role: checked === null || checked === undefined ? 'menuitem' : 'menuitemcheckbox',
                'aria-checked': checked === null || checked === undefined ? null : String(checked),
                'aria-keyshortcuts': e.kind === 'item' ? e.keys : null,
            }, e.label, e.kind === 'item' && e.keys ? h('kbd', { 'aria-hidden': 'true' }, e.keys) : null,
            e.kind === 'item' && e.description ? h('small', {}, e.description) : null);
            el.disabled = e.kind === 'item' && e.disabled;
            el.addEventListener('click', () => {
                if (e.kind === 'sub') { subMenu = e.id; draw(); return; }
                if (is('acts-twice')) getBody()?.onAct(e.id);
                getBody()?.onAct(e.id);
            });
            return [el];
        });
        const items = (): HTMLButtonElement[] => [...(panel?.querySelectorAll<HTMLButtonElement>('.kv-item:not(:disabled)') ?? [])];
        const onKey = (e: KeyboardEvent): void => {
            if (composing(e)) return;
            if (e.key === 'Escape') {
                if (!is('escape-leaks')) { e.preventDefault(); e.stopPropagation(); }
                close('escape');
                return;
            }
            if (e.key === 'Tab') { e.preventDefault(); close('other'); return; }
            const all = items();
            const at = all.indexOf(focused() as HTMLButtonElement);
            const to = ({ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
            if (to === undefined) return;
            e.preventDefault();
            all[(to + all.length) % all.length]?.focus();
        };
        function shut(): void {
            if (!panel) return;
            const had = panel.contains(focused());
            const leaving = panel;
            panel = null;
            subMenu = null;
            document.removeEventListener('pointerdown', outside, true);
            const done = (): void => {
                leaving.remove();
                if (is('no-onclosed')) return;
                getBody()?.onClosed();
                if (had && !is('loses-focus')) getAnchor().el?.focus();
            };
            if (is('clock-exit')) setTimeout(done, 120);
            else leave(leaving, done);
        }
        function draw(): void {
            const body = getBody();
            if (!body?.open) { shut(); return; }
            const sub = subMenu === null || !body.entries ? undefined : find(body.entries, subMenu);
            const list = sub ? sub.entries : body.entries;
            const born = !panel;
            if (!panel) {
                panel = h('div', { role: 'menu', class: 'kv-menu', tabindex: '-1' });
                panel.addEventListener('keydown', onKey);
                (is('outside-layer') ? document.body : slot.layer).append(panel);
                document.addEventListener('pointerdown', outside, true);
            }
            const held = panel.contains(focused()) ? focused()?.getAttribute(PART) : null;
            const { el: anchor, at } = getAnchor();
            if (anchor || !is('nameless-at-a-point')) panel.setAttribute('aria-label', sub ? sub.label : body.label);
            panel.replaceChildren(...(list ? entries(list) : [h('div', { role: 'status' }, body.loadingLabel)]));
            const r = anchor ? anchor.getBoundingClientRect() : { left: at?.x ?? 0, top: at?.y ?? 0, bottom: at?.y ?? 0 };
            const width = panel.offsetWidth;
            const height = panel.offsetHeight;
            panel.style.left = `${Math.max(4, Math.min(r.left, innerWidth - width - 4))}px`;
            panel.style.top = `${r.bottom + height + 4 > innerHeight ? Math.max(4, r.top - height - 2) : r.bottom + 2}px`;
            if (born || held !== null || focused() === document.body) {
                (items().find((x) => x.getAttribute(PART) === held) ?? items()[0] ?? panel).focus();
            }
        }
        return {
            draw,
            end(): void {
                document.removeEventListener('pointerdown', outside, true);
                panel?.remove();
                panel = null;
            },
        };
    }

    const buttonRole = component<'button'>((box, slot, get) => ({
        draw(p) {
            const had = box.firstElementChild === focused();
            const el = button(slot, p, 'root', () => get().onAct(), {
                'aria-expanded': p.expanded === null ? null : String(p.expanded),
                'aria-keyshortcuts': p.keys,
                'aria-description': p.description,
            });
            if (p.shape === 'block') el.classList.add('kv-block');
            if (p.badge) el.append(' ', h('em', {}, p.badge));
            if (p.keys && !p.iconOnly) el.append(h('kbd', { 'aria-hidden': 'true' }, p.keys));
            if (p.description && !p.iconOnly) el.append(h('small', { 'aria-hidden': 'true' }, p.description));
            box.replaceChildren(el);
            if (had) el.focus();
        },
    }));

    const actionsRole = component<'actions'>((box, slot, get) => {
        const menus = new Map<string, ReturnType<typeof popup>>();
        const itemOf = (id: string) => get().items.find((x) => x.id === id);
        let stop: string | null = null;
        const everSeen = new Map<string, Props['actions']['items'][number]>();
        return {
            draw(p) {
                const held = box.contains(focused()) ? focused()?.getAttribute(PART) ?? null : null;
                const row = h('div', { role: 'toolbar', 'aria-label': p.label, class: 'kv-row' });
                for (const item of p.items) everSeen.set(item.id, item);
                for (const item of is('keeps-removed') ? [...everSeen.values()] : p.items) {
                    row.append(button(slot, item, item.id, () => {
                        const menu = itemOf(item.id)?.menu;
                        if (menu) menu.onOpenChange(!menu.open, 'trigger');
                        else get().onAct(item.id);
                    }, item.menu ? { 'aria-haspopup': 'menu', 'aria-expanded': String(item.menu.open) } : {}));
                }
                const free = (): HTMLButtonElement[] => [...row.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
                const set = (current: HTMLButtonElement | undefined): void => {
                    if (is('no-tab-stop')) return;
                    for (const el of row.querySelectorAll('button')) el.tabIndex = el === current && !is('no-way-in') ? 0 : -1;
                };
                row.addEventListener('keydown', (e) => {
                    const all = free();
                    const at = all.indexOf(focused() as HTMLButtonElement);
                    const rtl = slot.dir === 'rtl' && !is('no-rtl');
                    const to = ({ ArrowRight: at + (rtl ? -1 : 1), ArrowLeft: at + (rtl ? 1 : -1), Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
                    if (to === undefined || at < 0) return;
                    e.preventDefault();
                    const next = all[(to + all.length) % all.length]!;
                    set(next);
                    stop = next.getAttribute(PART);
                    next.focus();
                });
                box.replaceChildren(row);
                const same = (id: string | null) => free().find((el) => el.getAttribute(PART) === id);
                set(same(held) ?? same(stop) ?? free()[0]);
                // A paint replaces the buttons: the focus goes to the same action, if it is still there.
                if (held !== null && !is('drops-focus')) same(held)?.focus();
                for (const [id, menu] of menus) {
                    if (p.items.some((i) => i.id === id && i.menu)) continue;
                    menu.end();
                    menus.delete(id);
                }
                for (const item of p.items) {
                    if (!item.menu) continue;
                    let menu = menus.get(item.id);
                    if (!menu) {
                        menu = popup(slot,
                            () => { const now = itemOf(item.id); return now?.menu ? { ...now.menu, label: now.label } : null; },
                            () => ({ el: box.querySelector<HTMLElement>(`[${PART}="${item.id}"]`) }));
                        menus.set(item.id, menu);
                    }
                    menu.draw();
                }
            },
            end() { for (const menu of menus.values()) menu.end(); },
        };
    });

    const menuRole = component<'menu'>((box, slot, get) => {
        const menu = popup(slot, get, () => (get().trigger ? { el: box.querySelector('button') } : { at: get().at }));
        return {
            draw(p) {
                if (p.trigger) {
                    const had = box.contains(focused());
                    const el = button(slot, p.trigger, 'trigger', () => get().onOpenChange(!get().open, 'trigger'),
                        { 'aria-haspopup': 'menu', 'aria-expanded': String(p.open) });
                    box.replaceChildren(el);
                    if (had) el.focus();
                }
                menu.draw();
            },
            end: () => menu.end(),
        };
    });

    const dialogRole = component<'dialog'>((_box, slot, get) => {
        let panel: HTMLDivElement | null = null;
        let veil: HTMLDivElement | null = null;
        let opener: HTMLElement | null = null;
        const id = nextId();
        const content = h('div');

        function close(p: Props['dialog']): void {
            if (!panel) return;
            const leaving = panel;
            const leavingVeil = veil!;
            const back = opener;
            panel = null;
            leave(leaving, () => {
                p.content?.remove();
                leaving.remove();
                leavingVeil.remove();
                if (is('no-onclosed')) return;
                get().onClosed();
                if (!is('loses-focus')) back?.focus();
            });
        }

        function open(p: Props['dialog']): HTMLDivElement {
            opener = focused();
            veil = h('div', { class: 'kv-veil' });
            const el = h('div', {
                class: 'kv-dialog', role: p.kind === 'alert' ? 'alertdialog' : 'dialog',
                'aria-modal': 'true', tabindex: '-1', 'aria-labelledby': id,
            });
            veil.addEventListener('mousedown', (e) => { if (!is('veil-takes-focus')) e.preventDefault(); }); // the focus stays inside
            veil.addEventListener('click', () => { if (get().kind === 'dialog') get().onOpenChange(false, 'outside'); });
            el.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape' || e.defaultPrevented || composing(e)) return;
                e.preventDefault();
                e.stopPropagation();
                if (is('closes-itself')) { el.remove(); veil!.remove(); panel = null; }
                get().onOpenChange(false, 'escape');
            });
            (is('outside-layer') ? document.body : slot.layer).append(veil, el);
            return el;
        }

        return {
            draw(p) {
                if (!p.open) { close(p); return; }
                panel ??= open(p);
                const born = !panel.childElementCount;
                if (p.content && content.firstChild !== p.content) content.replaceChildren(p.content);
                const held = panel.contains(focused()) ? focused() : null;
                const cross = p.kind === 'dialog'
                    ? button(slot, { label: is('hardcoded-text') ? 'Close' : p.closeLabel, iconOnly: true, icon: 'close' }, 'close', () => get().onOpenChange(false, 'close'))
                    : null;
                const footer = h('div', {}, ...p.actions.map((a) => button(slot, { ...a, icon: null, iconOnly: false }, a.id, () => get().onAct(a.id))));
                const header = h('div', {}, h('h2', { id }, p.title), cross);
                const description = p.description ? h('p', { id: `${id}-description` }, p.description) : null;
                if (description) panel.setAttribute('aria-describedby', description.id);
                // The content stays where it is, so that what is typed in it keeps the focus.
                for (const old of [...panel.children]) if (old !== content) old.remove();
                panel.prepend(header);
                if (description) header.after(description);
                if (!content.isConnected) panel.append(content);
                panel.append(footer);
                if (born) {
                    const safe = footer.children[p.actions.findIndex((a) => a.safe)];
                    const first = content.querySelector<HTMLElement>('input,textarea,button,select')
                        ?? (p.kind === 'alert' ? safe : footer.querySelector('button'))
                        ?? cross ?? panel;
                    (first as HTMLElement).focus();
                } else if (held && !held.isConnected) {
                    footer.querySelector('button')?.focus();
                }
            },
            end() {
                get().content?.remove();
                panel?.remove();
                veil?.remove();
            },
        };
    });

    const fieldRole = component<'field'>((box, _slot, get) => {
        let input: HTMLInputElement | HTMLTextAreaElement | null = null;
        let last: string | null = null;
        const id = is('duplicate-ids') ? 'kv-field' : nextId();
        const label = h('label', { for: id });
        const help = h('small', { id: `${id}-help` });
        const error = h('small', { id: `${id}-error`, class: 'kv-error' });

        function make(p: Props['field']): HTMLInputElement | HTMLTextAreaElement {
            const el = h(p.multiline ? 'textarea' : 'input', { id, [PART]: 'input', class: 'kv-input' });
            el.addEventListener('input', () => { last = el.value; get().onValue(el.value); });
            el.addEventListener('keydown', (event) => {
                const e = event as KeyboardEvent;
                if (e.isComposing && !is('ignores-ime')) return;
                const { onEnter, onEscape } = get();
                if (e.key === 'Enter' && (onEnter || is('swallows-enter'))) { e.preventDefault(); onEnter?.(); }
                if (e.key === 'Escape' && onEscape) { e.preventDefault(); e.stopPropagation(); onEscape(); }
            });
            el.addEventListener('blur', () => get().onLeave());
            box.append(label, el, help, error);
            return el;
        }

        return {
            draw(p) {
                input ??= make(p);
                label.textContent = p.label;
                label.hidden = p.hideLabel;
                if (p.hideLabel) input.setAttribute('aria-label', p.label);
                else input.removeAttribute('aria-label');
                help.textContent = p.help ?? '';
                error.textContent = p.error ?? '';
                if (p.error && !is('no-invalid')) input.setAttribute('aria-invalid', 'true');
                else input.removeAttribute('aria-invalid');
                input.setAttribute('aria-describedby', [p.help && help.id, p.error && error.id].filter(Boolean).join(' '));
                input.placeholder = p.placeholder ?? '';
                input.disabled = p.disabled;
                if (p.maxLength !== null) input.maxLength = p.maxLength;
                // Written only when it is not what was typed: writing moves the caret.
                if (is('forces-value') || p.value !== last) { input.value = p.value; last = p.value; }
            },
        };
    });

    const choiceRole = component<'choice'>((box, _slot, get) => {
        const name = nextId();
        return {
            draw(p) {
                const held = box.contains(focused()) ? focused()?.getAttribute(PART) ?? null : null;
                const options = p.options.map((o) => {
                    const input = h('input', { type: p.multiple ? 'checkbox' : 'radio', name, [PART]: o.value, 'aria-keyshortcuts': o.keys });
                    input.checked = p.value.includes(o.value);
                    input.disabled = p.disabled || o.disabled;
                    input.addEventListener('change', () => {
                        const value = get().value;
                        get().onValue(!p.multiple ? [o.value] : input.checked ? [...value, o.value] : value.filter((x) => x !== o.value));
                    });
                    const second = o.description ? h('small', {}, o.description) : null;
                    const label = h('label', { class: 'kv-option' }, input, o.label, o.badge ? h('em', {}, ` ${o.badge}`) : null, is('half-a-line') ? null : second);
                    return is('half-a-line') ? h('div', {}, label, second) : label;
                });
                box.replaceChildren(h('div', {
                    role: p.multiple ? 'group' : 'radiogroup', 'aria-label': p.label, 'aria-invalid': p.error ? 'true' : null,
                }, p.hideLabel ? null : h('b', {}, p.label), ...options, p.error ? h('small', {}, p.error) : null));
                if (held !== null) box.querySelector<HTMLElement>(`[${PART}="${held}"]`)?.focus();
            },
        };
    });

    const selectRole = component<'select'>((box, slot, get) => {
        let open = false;
        let panel: HTMLDivElement | null = null;
        let query = '';
        const trigger = h('button', { type: 'button', class: 'kv-btn', role: 'combobox', 'aria-haspopup': 'listbox', [PART]: 'trigger' });
        const label = h('span', { class: 'kv-label' });
        const list = h('div', { role: 'listbox', id: nextId() });
        trigger.setAttribute('aria-controls', list.id);
        const search = h('input', { type: 'text', class: 'kv-input' });

        const outside = (e: Event): void => {
            const target = e.composedPath()[0] as Node;
            if (open && !panel!.contains(target) && !trigger.contains(target)) set(false);
        };
        const option = (o: SelectProps['groups'][number]['options'][number]): HTMLElement => {
            const el = h('div', {
                role: 'option', tabindex: '-1', class: 'kv-item',
                'aria-selected': String(o.value === get().value), 'aria-disabled': o.disabled ? 'true' : null,
            }, o.label, o.description ? h('small', {}, o.description) : null);
            el.addEventListener('click', () => {
                if (o.disabled) return;
                get().onValue(o.value);
                set(false);
            });
            return el;
        };
        function fill(): void {
            const words = query.toLowerCase();
            const groups = get().groups
                .map((g) => ({ ...g, options: g.options.filter((o) => is('no-filter') || o.label.toLowerCase().includes(words)) }))
                .filter((g) => g.options.length || g.loading);
            list.replaceChildren(...(groups.length
                ? groups.flatMap((g) => [...(g.label ? [h('div', { class: 'kv-group' }, g.label)] : []), ...g.options.map(option)])
                : [h('div', {}, get().search?.empty ?? '')]));
        }
        function set(now: boolean, focus = true): void {
            if (now === open) return;
            open = now;
            get().onOpenChange(open);
            trigger.setAttribute('aria-expanded', String(open));
            if (!open) {
                document.removeEventListener('pointerdown', outside, true);
                panel!.remove();
                panel = null;
                if (focus) trigger.focus();
                return;
            }
            panel = h('div', { class: 'kv-menu' });
            if (get().search) panel.append(search);
            panel.append(list);
            (is('outside-layer') ? document.body : slot.layer).append(panel);
            document.addEventListener('pointerdown', outside, true);
            query = search.value = is('searches-the-choice') ? trigger.textContent! : '';
            search.placeholder = get().search?.placeholder ?? '';
            fill();
            const r = trigger.getBoundingClientRect();
            panel.style.left = `${Math.max(4, Math.min(r.left, innerWidth - panel.offsetWidth - 4))}px`;
            panel.style.top = `${r.bottom + panel.offsetHeight + 4 > innerHeight ? Math.max(4, r.top - panel.offsetHeight - 2) : r.bottom + 2}px`;
            (get().search ? search : list.querySelector<HTMLElement>('[role=option]'))?.focus();
        }
        const keys = (e: KeyboardEvent): void => {
            if (!open || composing(e)) return;
            if (e.key === 'Escape') {
                if (!is('escape-leaks')) { e.preventDefault(); e.stopPropagation(); }
                set(false);
                return;
            }
            const all = [...list.querySelectorAll<HTMLElement>('[role=option]:not([aria-disabled])')];
            const at = all.indexOf(focused()!);
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                (at >= 0 ? all[at] : all[0])?.click();
            }
        };
        search.addEventListener('input', () => { query = search.value; fill(); });
        search.addEventListener('keydown', keys);
        list.addEventListener('keydown', keys);
        trigger.addEventListener('click', () => {
            if (!open && !is('silent-groups')) for (const g of get().groups) if (!g.open) get().onGroupOpen(g.id);
            set(!open);
        });
        return {
            draw(p, first) {
                if (first) box.append(label, trigger);
                list.setAttribute('aria-label', p.label);
                search.setAttribute('aria-label', p.search?.placeholder ?? p.label);
                label.textContent = p.hideLabel ? '' : p.label;
                trigger.classList.toggle('kv-quiet', p.emphasis === 'quiet');
                trigger.disabled = p.disabled;
                const chosen = p.groups.flatMap((g) => g.options).find((o) => o.value === p.value);
                trigger.replaceChildren(is('silent-choice') ? h('span', { 'aria-hidden': 'true' }, chosen?.label ?? p.placeholder) : chosen?.label ?? p.placeholder);
                trigger.setAttribute('aria-label', p.label);
                trigger.setAttribute('aria-expanded', String(open));
                if (!open) return;
                search.placeholder = p.search?.placeholder ?? '';
                const had = list.contains(focused());
                fill();
                if (had) list.querySelector<HTMLElement>('[role=option]')?.focus();
            },
            end() {
                document.removeEventListener('pointerdown', outside, true);
                panel?.remove();
            },
        };
    });

    const tabsRole = component<'tabs'>((box, slot, get) => ({
        draw(p) {
            const held = box.contains(focused());
            const list = h('div', { role: 'tablist', 'aria-label': p.label }, ...p.items.map((item) => {
                const tab = h('button', {
                    type: 'button', role: 'tab', class: 'kv-btn', id: item.tabId, 'aria-controls': item.panelId,
                    'aria-selected': String(item.id === p.value), tabindex: item.id === p.value ? '0' : '-1', [PART]: item.id,
                }, item.done ? h('span', { 'aria-hidden': 'true' }, '✓ ') : '', item.label,
                item.done && p.doneLabel && !is('silent-done') ? h('span', { class: 'kv-sr' }, `, ${p.doneLabel}`) : '');
                tab.disabled = item.disabled;
                tab.addEventListener('click', () => get().onValue(item.id));
                return tab;
            }));
            list.addEventListener('keydown', (e) => {
                const all = p.items.filter((i) => !i.disabled);
                const at = all.findIndex((i) => i.id === p.value);
                const step = slot.dir === 'rtl' ? -1 : 1;
                const to = ({ ArrowRight: at + step, ArrowLeft: at - step, Home: 0, End: all.length - 1 } as Record<string, number>)[e.key];
                if (to === undefined) return;
                e.preventDefault();
                get().onValue(all[(to + all.length) % all.length]!.id);
            });
            box.replaceChildren(list);
            if (held) list.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
        },
    }));

    return defineKit({
        contract: 1,
        name: fault ? `vanilla-${fault}` : 'vanilla',
        roles: {
            button: buttonRole, actions: actionsRole, menu: menuRole, dialog: dialogRole,
            field: fieldRole, choice: choiceRole, select: selectRole, tabs: tabsRole,
        },
    });
}
