/**
 * What core and the plugins ask of a UI kit: ROLES, never elements. Values and callbacks only;
 * nothing here knows the DOM or a framework, so the same props serve the web and React Native
 * (this file, `fill.ts` and `filter.ts` are type-checked without the DOM library).
 */
import type { APARTE_ICON_GLYPHS } from '../icons/glyphs.js';

/**
 * Raised when a kit written for the previous number could draw something wrong. A new optional
 * key is not raising; a new value of an existing key is: a file already copied into an app would
 * draw it wrong, without an error.
 */
export const ROLE_CONTRACT = 1;

/** A tone a kit does not know is `neutral`. */
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
export type Emphasis = 'quiet' | 'soft' | 'solid';
/** A hint: a library with one size ignores it. */
export type Size = 'sm' | 'md' | 'lg';
/** One of core's glyphs, a name the app registered, or an SVG the APP wrote (`<svg…`), drawn as it is: never the words of a model. */
export type IconName = keyof typeof APARTE_ICON_GLYPHS | (string & {});
export type OpenCause = 'trigger' | 'escape' | 'outside' | 'pick' | 'close' | 'other';
/** Viewport coordinates. */
export interface Point { readonly x: number; readonly y: number }

/** Shared by what opens. `open` is core's: the kit asks with `onOpenChange` and shows what it is told. */
export interface Opens {
    open: boolean;
    /**
     * An Escape that closes it is cancelled AND stopped, as in a `field`. `'pick'` is what core tells
     * whoever asked for the role: after a choice, a kit calls `onAct` and nothing else.
     */
    onOpenChange(open: boolean, cause: OpenCause): void;
    /** The surface has left the screen, exit animation included. */
    onClosed(): void;
}

export interface MenuItem {
    kind: 'item'; id: string; label: string; description: string | null; icon: IconName | null;
    tone: Tone; disabled: boolean;
    /** `null`: not a checkable entry. */
    checked: boolean | null;
    /** Stays open after the pick. */
    keepOpen: boolean;
    /** Its shortcut, as a button's: at the far edge, shown and announced, not in the name. The page hears it, not the menu. */
    keys: string | null;
}
export type MenuEntry =
    | MenuItem
    | { kind: 'separator' }
    | { kind: 'group'; label: string; entries: readonly MenuEntry[] }
    | { kind: 'sub'; id: string; label: string; icon: IconName | null; entries: readonly MenuEntry[] };

export interface MenuBody extends Opens {
    /** `null`: still loading. */
    entries: readonly MenuEntry[] | null;
    loadingLabel: string;
    /** In the gesture, and alone: core closes the menu first, unless the entry says `keepOpen`. */
    onAct(id: string): void;
}

export interface ActionItem {
    id: string; label: string; icon: IconName | null; iconOnly: boolean;
    tone: Tone; disabled: boolean;
    /** `null`: not a toggle. */
    pressed: boolean | null;
    /** Not `null`: the button opens this menu, and `onAct` of the row is not called for it. */
    menu: MenuBody | null;
}

export interface DialogAction { id: string; label: string; tone: Tone; emphasis: Emphasis; disabled: boolean;
    /** The answer that changes nothing: it takes the focus of an `alert`. Core marks exactly one. */
    safe: boolean }
export interface ChoiceOption { value: string; label: string; description: string | null;
    /** One word beside the label ("Recommended"): read with it, never the only place a thing is said by colour. */
    badge: string | null;
    /** As a button's: shown and announced, not in the name. */
    keys: string | null; disabled: boolean }
export interface SelectOption { value: string; label: string; description: string | null; disabled: boolean }
export interface SelectGroup {
    id: string;
    /** `null`: its options stand at the top level. */
    label: string | null;
    open: boolean; loading: boolean;
    options: readonly SelectOption[];
}
export interface TabItem { id: string; label: string; done: boolean; disabled: boolean; tabId: string; panelId: string }

/** `C`: a content the chat gives. An `HTMLElement` for core, a node of the framework for its kits. */
export interface RoleProps<C> {
    button: {
        /** Always its name; visible unless `iconOnly`, and then also its tooltip. */
        label: string;
        description: string | null;
        /** One word beside the label ("Recommended"), read with it: it is in the name. */
        badge: string | null;
        /** A name nobody has drawn does not come here: `null`, and `iconOnly` is `false`. */
        icon: IconName | null; iconOnly: boolean;
        tone: Tone; emphasis: Emphasis; size: Size;
        /** `block`: the whole width, its words start at the start and wrap. */
        shape: 'auto' | 'round' | 'block';
        disabled: boolean; pressed: boolean | null; expanded: boolean | null;
        /** `'1'`: shown, and announced as its shortcut (`aria-keyshortcuts`); never a part of its name. */
        keys: string | null;
        onAct(): void;
    };
    /** A toolbar named by `label`: one tab stop, the arrows, Home and End between its buttons, mirrored in `rtl`. */
    actions: { label: string; size: Size; items: readonly ActionItem[]; onAct(id: string): void };
    menu: MenuBody & {
        label: string;
        trigger: { label: string; icon: IconName | null; iconOnly: boolean; size: Size; disabled: boolean } | null;
        /** No trigger: it opens there. */
        at: Point | null;
    };
    dialog: Opens & {
        /** `alert`: a question. Escape closes it, a click beside it does not, and it has no close button. */
        kind: 'dialog' | 'alert';
        title: string; description: string | null;
        /** For a `dialog`: an `alert` has no close button. */
        closeLabel: string;
        size: Size;
        content: C | null;
        actions: readonly DialogAction[];
        /** In the gesture, and alone: core closes an `alert` first. A `dialog` stays open until `open` says otherwise. */
        onAct(id: string): void;
    };
    field: {
        label: string; hideLabel: boolean; help: string | null; error: string | null;
        placeholder: string | null; value: string; multiline: boolean;
        maxLength: number | null; size: Size; disabled: boolean;
        /** May fire during an IME composition. */
        onValue(value: string): void;
        /** Never during one. */
        onLeave(): void;
        /**
         * `null`: nobody listens, and the kit lets the key go on (a dialog around the field closes,
         * a form sends). A key it does answer to is cancelled, and an Escape is stopped too:
         * cancelled alone, an app's dialog around the chat closes on the same press.
         *
         * `onEnter` is always `null` with `multiline`: core hears Ctrl or ⌘ with Enter itself, and
         * Enter alone writes a line.
         */
        onEnter: (() => void) | null;
        onEscape: (() => void) | null;
    };
    choice: {
        label: string; hideLabel: boolean; error: string | null; multiple: boolean;
        options: readonly ChoiceOption[];
        value: readonly string[]; disabled: boolean;
        onValue(value: readonly string[]): void;
    };
    select: {
        label: string; hideLabel: boolean; placeholder: string; loadingLabel: string;
        /** One of the options, or `null`: a value no option has is not told. */
        value: string | null;
        groups: readonly SelectGroup[];
        search: { placeholder: string; empty: string } | null;
        /** `quiet`: no frame, for a list that sits in the message box. `soft`: a visible one. */
        emphasis: Emphasis;
        size: Size; disabled: boolean;
        onValue(value: string): void;
        /** The kit's own state, told. */
        onOpenChange(open: boolean): void;
        /** A kit that cannot fold says it for every group, on opening. */
        onGroupOpen(id: string): void;
    };
    tabs: {
        label: string; value: string;
        items: readonly TabItem[];
        /** Read with a tab whose `done` is `true` ("Answered"): its tick alone is silent. */
        doneLabel: string | null;
        /** A request: core may leave `value` as it is. An arrow asks for the tab it reaches. */
        onValue(id: string): void;
    };
}
export type Role = keyof RoleProps<unknown>;

// ─── What core, a plugin or an app writes ────────────────────────────────────

type Ask<P, Need extends keyof P> = Pick<P, Need> & Partial<Omit<P, Need>>;

export type MenuEntryAsk =
    | (Ask<Omit<MenuItem, 'kind'>, 'id' | 'label'> & { kind?: 'item' })
    | { kind: 'separator' }
    | { kind: 'group'; label: string; entries: readonly MenuEntryAsk[] }
    | { kind: 'sub'; id: string; label: string; icon?: IconName | null; entries: readonly MenuEntryAsk[] };
/** Without `open`, core opens and closes it by itself, and `onOpenChange` tells. With it, the asker decides. */
export type MenuBodyAsk = Ask<Omit<MenuBody, 'entries'>, 'onAct'> & { entries: readonly MenuEntryAsk[] | null };
/**
 * What `actionMenu()` hands back, and nothing else: the browser has no menu, so a row's menu comes
 * with the call. A plain object in its place does not compile. A mark for the type alone.
 */
declare const MADE: unique symbol;
export interface MadeByActionMenu { readonly [MADE]: true }
export type ActionItemAsk = Ask<Omit<ActionItem, 'menu'>, 'id' | 'label'> & { menu?: (MenuBodyAsk & MadeByActionMenu) | null };

export interface RoleAsk<C> {
    button: Ask<RoleProps<C>['button'], 'label' | 'onAct'>;
    actions: { label: string; size?: Size; items: readonly ActionItemAsk[]; onAct(id: string): void };
    menu: MenuBodyAsk & {
        label: string;
        trigger?: Ask<NonNullable<RoleProps<C>['menu']['trigger']>, 'label'> | null;
        at?: Point | null;
    };
    dialog: Ask<Omit<RoleProps<C>['dialog'], 'actions'>, 'title' | 'closeLabel'> & { actions?: readonly Ask<DialogAction, 'id' | 'label'>[] };
    field: Ask<RoleProps<C>['field'], 'label' | 'onValue'>;
    choice: Ask<Omit<RoleProps<C>['choice'], 'options'>, 'label' | 'value' | 'onValue'> & { options: readonly Ask<ChoiceOption, 'value' | 'label'>[] };
    select: Ask<Omit<RoleProps<C>['select'], 'groups'>, 'label' | 'value' | 'onValue'> & {
        groups: readonly (Ask<Omit<SelectGroup, 'options'>, 'id'> & { options: readonly Ask<SelectOption, 'value' | 'label'>[] })[];
    };
    tabs: Ask<Omit<RoleProps<C>['tabs'], 'items'>, 'label' | 'value' | 'onValue'> & { items: readonly Ask<TabItem, 'id' | 'label'>[] };
}
