/**
 * The page side of the kit conformance suite: it takes a UI kit and puts `window.conformance`
 * on the page, which `scenarios.ts` drives to ask for roles and read what the kit was told.
 *
 *     startConformance(kit);             // a kit of components or classes
 *     startConformance(null);            // the browser's own elements
 *
 * An app with a kit of its own imports this file by relative path. `options.faulty` hands over a
 * kit whose real `button` component throws; without it the harness writes one.
 */
import {
    AparteConfig, actionMenu, aparteGlobalConfig, attachConfig, mountActions, mountButton,
    mountChoice, mountDialog, mountField, mountMenu, mountSelect, mountTabs,
    type ActionItemAsk, type MenuBodyAsk, type Role, type RoleAsk, type RoleHandle, type RoleOptions,
} from '@aparte/core';
import {
    defineKit, mountedRoles, type AparteKit, type RoleMount, type RoleProps, type RoleSlot,
} from '@aparte/core/kit';
import { checkKit, type Checked } from './check';

/** When the faulty kit's `button` throws. */
export type FaultMoment = 'mount' | 'update' | 'click';

export interface ConformanceOptions {
    faulty?: (when: FaultMoment) => AparteKit;
}

type CallbackName = 'onAct' | 'onOpenChange' | 'onClosed' | 'onValue' | 'onEnter' | 'onEscape' | 'onLeave' | 'onGroupOpen';

/** A scenario leaves out the callbacks it does not care about: the harness spies on all of them. */
type Loose<T> = Omit<T, CallbackName> & Partial<Pick<T, CallbackName & keyof T>>;
type MenuLoose = Loose<MenuBodyAsk>;
type RowItem = Omit<ActionItemAsk, 'menu'> & { menu?: MenuLoose | null };

export type Ask<R extends Role> = R extends 'actions'
    ? Omit<Loose<RoleAsk<HTMLElement>['actions']>, 'items'> & { items: readonly RowItem[] }
    : Loose<RoleAsk<HTMLElement>[R]>;

export type Patch<R extends Role> = Partial<Ask<R>> | ((ask: Ask<R>) => Partial<Ask<R>>);

/** One thing core told the asker. */
export interface Call {
    who: string;
    cb: CallbackName;
    args: unknown[];
    /** Where the focus was at that moment. */
    focus: string;
    /** The type of the event being handled: `null` once the person's gesture is over. */
    gesture: string | null;
}

export interface Leftovers {
    layerNodes: number;
    blocked: boolean;
    locked: string;
    surfaces: number;
    roles: number;
}

export interface Conformance {
    readonly log: Call[];
    readonly stats: { mounts: number; updates: number; destroys: number; readies: number; late: number };
    readonly errors: string[];
    readonly root: HTMLElement;
    readonly kit: AparteKit | null;
    readonly faultyIsReal: boolean;
    readonly mountedRoles: typeof mountedRoles;
    /** How this kit draws a role. */
    has(role: Role): 'component' | 'classes' | 'native';
    /** Empties the page and puts a "chat" on it. */
    stage(html?: string): HTMLElement;
    /** Changes the page's kit: the one under test when left out, the browser's elements with `null`. */
    useKit(next?: AparteKit | null): void;
    /** A second configuration, with its kit, on a part of the page. */
    ownKit(el: HTMLElement, next: AparteKit | null): AparteConfig;
    faulty(when: FaultMoment): AparteKit;
    /** What the checker a reader copies beside their kit says of this one (`check.ts`). */
    check(within?: string): Promise<Checked[]>;
    /** Asks for a role in a new box, with the callbacks noted. */
    mount<R extends Role>(name: string, role: R, ask: Ask<R>, options?: { parent?: Element; owner?: Element }): RoleHandle<R>;
    update<R extends Role>(name: string, patch: Patch<R>): void;
    /** An `onOpenChange` that does what it is asked. */
    follow(name: string): (open: boolean) => void;
    handle(name: string): RoleHandle<Role>;
    box(name: string): HTMLElement;
    destroy(name: string): void;
    calls(who: string, cb?: CallbackName): Call[];
    /** The part that has the focus, by `data-aparte-part`; `BODY` when nothing has it. */
    part(): string;
    /** What a kit left on the screen: all zero once everything is removed. */
    left(): Leftovers;
}

declare global {
    interface Window { conformance: Conformance }
}

const CALLBACKS: Record<Role, readonly CallbackName[]> = {
    button: ['onAct'],
    actions: ['onAct'],
    menu: ['onAct', 'onOpenChange', 'onClosed'],
    dialog: ['onAct', 'onOpenChange', 'onClosed'],
    field: ['onValue', 'onEnter', 'onEscape', 'onLeave'],
    choice: ['onValue'],
    select: ['onValue', 'onOpenChange', 'onGroupOpen'],
    tabs: ['onValue'],
};

// The harness treats every role alike, so what it holds is untyped: the types are for the scenarios.
type AnyAsk = Record<string, unknown>;
type AnyMount = (box: HTMLElement, ask: AnyAsk, options: RoleOptions) => RoleHandle<Role>;
type AnyKitMount = RoleMount<Role>;

const MOUNTS = {
    button: mountButton, actions: mountActions, menu: mountMenu, dialog: mountDialog,
    field: mountField, choice: mountChoice, select: mountSelect, tabs: mountTabs,
} as unknown as Record<Role, AnyMount>;

interface Asked { role: Role; ask: AnyAsk; box: HTMLElement; handle: RoleHandle<Role> }

export function startConformance(kit: AparteKit | null, options: ConformanceOptions = {}): Conformance {
    const log: Call[] = [];
    const stats = { mounts: 0, updates: 0, destroys: 0, readies: 0, late: 0 };
    const errors: string[] = [];
    addEventListener('error', (e) => errors.push(String(e.message)));
    addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));

    /** The same kit, counting what core tells it. */
    const counted = (from: AparteKit | null): AparteKit | null => from && ({
        ...from,
        roles: Object.fromEntries(Object.entries(from.roles).map(([role, how]) => {
            if (typeof how !== 'function') return [role, how];
            const mount: AnyKitMount = (box, props, slot) => {
                stats.mounts++;
                let alive = true;
                const seen = Object.create(slot, {
                    ready: { value: () => { stats.readies++; slot.ready(); } },
                    failed: { value: (error: unknown) => slot.failed(error) },
                }) as RoleSlot;
                const view = (how as AnyKitMount)(box, props, seen);
                return {
                    update(next) { stats.updates++; if (!alive) stats.late++; view.update(next); },
                    destroy() { stats.destroys++; alive = false; view.destroy(); },
                };
            };
            return [role, mount];
        })) as AparteKit['roles'],
    });

    /** Stands in for the `button` of a kit that has none to make faulty. */
    const plainButton: RoleMount<'button'> = (box, first, slot) => {
        const el = document.createElement('button');
        let props = first;
        const draw = (): void => { el.textContent = props.label; el.dataset['apartePart'] = 'root'; slot.ready(); };
        el.addEventListener('click', () => props.onAct());
        box.append(el);
        draw();
        return { update(next) { props = next; draw(); }, destroy: () => el.remove() };
    };
    /** The fault is in the mount function, whatever draws the button. */
    const throwingKit = (when: FaultMoment): AparteKit => {
        const own = kit?.roles.button;
        const button: RoleMount<'button'> = (box, props, slot) => {
            if (when === 'mount') throw new Error('faulty at mount');
            const how = typeof own === 'function' ? own : plainButton;
            const bad = (p: RoleProps<HTMLElement>['button']): RoleProps<HTMLElement>['button'] =>
                (when === 'click' ? { ...p, onAct() { throw new Error('faulty on click'); } } : p);
            const view = how(box, bad(props), slot);
            return {
                update(next) { if (when === 'update') throw new Error('faulty at update'); view.update(bad(next)); },
                destroy: () => view.destroy(),
            };
        };
        return defineKit({ ...kit, contract: 1, name: `${kit?.name ?? 'native'}-faulty`, roles: { ...kit?.roles, button } });
    };

    const root = document.querySelector<HTMLElement>('#stage')
        ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'stage' }));
    const asked = new Map<string, Asked>();
    const of = (name: string): Asked => {
        const one = asked.get(name);
        if (!one) throw new Error(`nothing mounted as '${name}'`);
        return one;
    };
    const partOf = (): string => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) return 'BODY';
        // Some libraries keep the focus on the box and name the piece it is on.
        const at = el.getAttribute('aria-activedescendant');
        const on = at ? document.getElementById(at) : null;
        return on?.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? el.closest('[data-aparte-part]')?.getAttribute('data-aparte-part') ?? (el.id || el.tagName);
    };

    const spy = (name: string, role: Role, ask: AnyAsk): AnyAsk => {
        const out: AnyAsk = { ...ask };
        for (const cb of CALLBACKS[role]) {
            // `null` says nobody listens, and the kit must be told just that.
            if (ask[cb] === null) continue;
            out[cb] = (...args: unknown[]): unknown => {
                log.push({
                    who: name, cb, focus: partOf(), gesture: window.event?.type ?? null,
                    args: args.map((a) => (a instanceof Node ? 'node' : a)),
                });
                return (ask[cb] as ((...a: unknown[]) => unknown) | undefined)?.(...args);
            };
        }
        if (role === 'actions') {
            out['items'] = (ask['items'] as readonly RowItem[]).map((item) => (item.menu
                ? { ...item, menu: actionMenu(spy(`${name}.${item.id}`, 'menu', item.menu as AnyAsk) as unknown as MenuBodyAsk) }
                : item));
        }
        return out;
    };

    const setKit = (next: AparteKit | null): void => aparteGlobalConfig.setKit(next);
    const underTest = counted(kit);

    const conformance: Conformance = {
        log, stats, errors, root, mountedRoles,
        kit: underTest,
        faultyIsReal: !!options.faulty,
        has: (role) => {
            const how = kit?.roles[role];
            return typeof how === 'function' ? 'component' : how ? 'classes' : 'native';
        },
        stage(html = '') {
            for (const { handle } of [...asked.values()].reverse()) handle.destroy();
            asked.clear();
            root.innerHTML = `<div class="stage-chat" data-chat data-aparte-chat>${html}</div>`;
            setKit(underTest);
            return root.firstElementChild as HTMLElement;
        },
        useKit(next) { setKit(next === undefined ? underTest : next); },
        ownKit(el, next) {
            const own = new AparteConfig();
            own.setKit(next);
            attachConfig(el, own);
            return own;
        },
        faulty: (when) => options.faulty?.(when) ?? throwingKit(when),
        check: (within) => checkKit(kit ?? { contract: 1, name: 'native', roles: {} }, { within: within ? document.querySelector(within) : undefined }),
        mount<R extends Role>(name: string, role: R, ask: Ask<R>, at: { parent?: Element; owner?: Element } = {}) {
            const box = document.createElement('div');
            box.className = 'stage-box';
            box.dataset['box'] = name;
            (at.parent ?? root.querySelector('[data-chat]') ?? root).append(box);
            const record = ask as unknown as AnyAsk;
            const handle = MOUNTS[role](box, spy(name, role, record), { owner: at.owner ?? box });
            asked.set(name, { role, ask: record, box, handle });
            return handle as unknown as RoleHandle<R>;
        },
        update<R extends Role>(name: string, patch: Patch<R>) {
            const one = of(name);
            const change = typeof patch === 'function' ? patch(one.ask as unknown as Ask<R>) : patch;
            one.ask = { ...one.ask, ...(change as AnyAsk) };
            (one.handle as unknown as { update(ask: AnyAsk): void }).update(spy(name, one.role, one.ask));
        },
        follow: (name) => (open) => conformance.update<'menu'>(name, { open }),
        handle: (name) => of(name).handle,
        box: (name) => of(name).box,
        destroy(name) {
            const one = of(name);
            asked.delete(name);
            one.handle.destroy();
            one.box.remove();
        },
        calls: (who, cb) => log.filter((call) => call.who === who && (!cb || call.cb === cb)),
        part: partOf,
        left() {
            const layers = [...document.querySelectorAll('[data-aparte-layer]')];
            const style = getComputedStyle(document.body);
            return {
                layerNodes: layers.reduce((n, layer) => n + layer.querySelectorAll('[role]').length, 0),
                blocked: style.pointerEvents === 'none' || root.closest('[inert],[aria-hidden="true"]') !== null
                    || root.querySelector(':scope > [inert], :scope > [aria-hidden="true"]') !== null,
                locked: style.overflow === 'hidden' ? 'overflow' : '',
                surfaces: [...document.querySelectorAll('[role=menu],[role=dialog],[role=alertdialog],[role=listbox],dialog[open]')]
                    .filter((e) => e.checkVisibility?.() ?? true).length,
                roles: mountedRoles().live,
            };
        },
    };
    window.conformance = conformance;
    conformance.stage();
    document.documentElement.dataset['conformance'] = 'ready';
    return conformance;
}
