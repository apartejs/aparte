/** What core gives a kit on the web: where to draw, where to float, and how to answer. */
import type { AparteMountedView } from '../types/tools.js';
import type {
    ActionItem, ChoiceOption, DialogAction, IconName, MenuEntry, Role, RoleProps, TabItem,
} from './contract.js';

export type { AparteMountedView };

/** Everything a mount function may need besides its props. */
export interface RoleSlot {
    readonly role: Role;
    /**
     * Where anything that floats goes. One per level: the chat, then each dialog. Core makes it
     * when it is first read, and moves it to the right place at each opening: keep the ELEMENT,
     * never its position.
     */
    readonly layer: HTMLElement;
    readonly dir: 'ltr' | 'rtl';
    /** The role whose content holds this one, for a library that needs its children in its own tree. */
    readonly parent: RoleSlot | null;
    /** The SVG of a name, from the app's icon set; `''` for a name nobody registered. */
    icon(name: IconName): string;
    /** What was last asked is in the page AND can take the focus. Called after the mount and after every update. */
    ready(): void;
    /** The component failed: core draws the browser's element in its place. */
    failed(error: unknown): void;
    /** Optional, after `destroy()`: everything it drew has left the page. For a library that takes it away a turn later. */
    gone(): void;
    /** What the nearest wrapper left under the kit's `outlet` on an element of its own, or `null`. Read it one turn after the mount. */
    readonly outlet: unknown;
    /**
     * A choice is about to act, in the person's gesture: what `update` says then must be on the
     * page when it returns. A library that still holds the focus in its menu makes a copy fail.
     */
    readonly picked: boolean;
}

/** The protocol core already uses for tool cards: mount once, update, destroy. `box` is core's, in the page, empty. */
export type RoleMount<R extends Role> =
    (box: HTMLElement, props: RoleProps<HTMLElement>[R], slot: RoleSlot) => AparteMountedView<RoleProps<HTMLElement>[R]>;

/** A class list, or a function of what is drawn and of the box it is drawn in. */
export type RoleClass<P> = string | ((props: P, box: HTMLElement) => string);
type P = RoleProps<HTMLElement>;

/** Classes on the browser's elements core draws, one key per part. A part left out has no class. */
export interface RoleClasses {
    button: { root?: RoleClass<P['button']>; label?: string; badge?: string; description?: string; keys?: string };
    actions: { root?: RoleClass<P['actions']>; item?: RoleClass<ActionItem> };
    menu: {
        trigger?: RoleClass<P['menu']>; panel?: RoleClass<{ label: string }>; item?: RoleClass<MenuEntry>; body?: string;
        description?: string; group?: string; separator?: string; status?: string; chevron?: string; keys?: string;
        /** A short status at the far edge of an entry ("On trial"), in the list a "/" opens. No role asks for one. */
        badge?: string;
    };
    dialog: {
        root?: RoleClass<P['dialog']>; header?: string; title?: string; close?: string; body?: string; description?: string;
        footer?: string; action?: RoleClass<DialogAction>;
    };
    field: { root?: RoleClass<P['field']>; label?: string; input?: RoleClass<P['field']>; help?: string; error?: string };
    choice: {
        root?: RoleClass<P['choice']>; label?: string; option?: RoleClass<ChoiceOption & { selected: boolean }>; input?: RoleClass<P['choice']>;
        body?: string; description?: string; badge?: string; keys?: string; error?: string;
    };
    select: {
        root?: RoleClass<P['select']>; label?: string; input?: RoleClass<P['select']>;
        /** Ours alone, not for a kit of yours: a list drawn in its box instead of a `<select>`, nothing floated. */
        draw?(box: HTMLElement, props: P['select']): { update(props: P['select']): void; destroy(): void };
    };
    tabs: { root?: RoleClass<P['tabs']>; tab?: RoleClass<TabItem & { selected: boolean }> };
}

/** Classes alone make a kit by themselves. With a component to mount, make it with `defineKit()`. */
export interface AparteKit {
    /** The contract it was written for: a number written in the kit's own file. */
    readonly contract: number;
    /** For the one warning in development. */
    readonly name: string;
    /** Absent: the browser's element. */
    readonly roles: { readonly [R in Role]?: RoleClasses[R] | RoleMount<R> };
    /**
     * For a kit of components: the classes of the few buttons, menus and dialogs core keeps
     * drawing itself (the copy button of a code block, among a hundred in one reply). Left out,
     * they wear core's plain drawing in the kit's colours.
     */
    readonly classes?: Partial<Pick<RoleClasses, 'button' | 'menu' | 'dialog'>>;
    /** The key a wrapper leaves its way in under, on its own element (`slot.outlet`). */
    readonly outlet?: symbol;
    /** What mounts its components: put here by `defineKit()`, from `@aparte/core/kit`. */
    readonly engine?: KitEngine;
}

// ─── Between core and the engine a kit carries. Not for a kit. ───────────────

/** How a role is drawn now. */
export interface Drawing {
    /** What it was last told is in the page. */
    readonly ready: boolean;
    /** A component is in the page: it says itself when it has closed. */
    readonly mounted?: boolean;
    readonly layer?: HTMLElement | null;
    start?(): void;
    /** Its element is in the page now, and was not when it was asked for. */
    arrived?(): void;
    /** Someone wants it on the screen. */
    now?(): void;
    update(props: P[Role]): void;
    /** `picked`: a choice is about to act, and what is open is leaving; `acted`: it did. */
    surface?(what: 'open' | 'picked' | 'acted' | 'closed'): void;
    /** The dialog around it closed. */
    rest?(): void;
    destroy(): void;
}
/** What the engine knows of a role. */
export interface RoleHost {
    readonly kind: { readonly role: Role };
    readonly box: HTMLElement;
    readonly owner: Element;
    readonly props: P[Role];
    readonly open: boolean;
    readonly busy: boolean;
    readonly kitMoved: boolean;
    icon(name: string): string;
    undraw(): void;
    draw(): void;
    /** What was asked is drawn. */
    flush(): void;
    failed(error: unknown): void;
    left(): void;
}
export type KitEngine = (host: RoleHost, how: RoleMount<Role>, kit: AparteKit) => Drawing;

/** A kit by framework puts this on each part it draws, so core finds it. */
export const PART = 'data-aparte-part';
