import { test } from '@playwright/test';

/**
 * What a library cannot meet, by the project that runs it. Each is one check a scenario skips: the
 * rest of the scenario still runs.
 */
export interface Limits {
    /** The events the app may see outside itself while a surface of the chat is open. */
    clicksOutside: readonly string[];
    /** The axe rules the library breaks by itself on the page underneath what it opens. */
    axeUnderneath: readonly string[];
    /** Buttons whose colours are the library's, under what axe asks of words: white on its blue, its blue on white. */
    ownColours: RegExp | null;
    /** A menu may scroll inside the chat's own clip instead of leaving it. */
    menuKeepsToTheClip: boolean;
    /** Tabs that do not all fit are turned over with two arrows, so one of them may be cut. */
    tabsArePaged: boolean;
    /** A kit of classes has no component of its own, so nothing in it can read what the app provides. */
    drawsByClass: boolean;
    /** The library has no icons: the kit keeps aparté's, everywhere alike. */
    noIcons: boolean;
    /** What says dark on a part of a page: an attribute and its value. `null` when the library has one side for the whole page. */
    darkPart: readonly [name: string, value: string] | null;
    /** What the library writes in the console of development and that changes nothing, with the scenario that shows it. */
    noise: RegExp | null;
}

const NONE: Limits = { clicksOutside: [], axeUnderneath: [], ownColours: null, menuKeepsToTheClip: false, tabsArePaged: false, drawsByClass: false, noIcons: false, darkPart: ['class', 'dark'], noise: null };

const BY_PROJECT: Record<string, Partial<Limits>> = {
    /**
     * Base UI measures the room a menu has from every ancestor that clips, also when the menu is in
     * the browser's top layer, where nothing clips it. In a chat with both a transform and a hidden
     * overflow its menu is as tall as the chat allows, and scrolls.
     */
    'kit-shadcn': { menuKeepsToTheClip: true },
    /**
     * Radix takes the pointer away from the page while a menu is open, so the click that chooses an
     * entry lands on `<html>`; and it hides the page behind from a screen reader by `aria-hidden`,
     * on elements that can take the focus.
     */
    'kit-shadcn-radix': { clicksOutside: ['click on the page itself'], axeUnderneath: ['aria-hidden-focus'] },
    /**
     * Bits closes a menu as the button of the mouse comes up on an entry: the click that follows has
     * nothing under it any more, and lands on `<html>`.
     */
    'kit-shadcn-svelte': { clicksOutside: ['click on the page itself'] },
    /** Material's tabs are 90 px wide at least, with 48 px of padding, and paged once they are wider than their row. */
    'kit-material': { tabsArePaged: true },
    'kit-bootstrap': { drawsByClass: true, darkPart: ['data-bs-theme', 'dark'] },
    'kit-daisyui': { drawsByClass: true, noIcons: true, darkPart: ['data-theme', 'dark'] },
    'kit-tailwind': { drawsByClass: true, noIcons: true },
    /**
     * As it shows a hint, Ant Design compares the roots of the button and of the hint. A reply that leaves in
     * the same drawing is out of the page by then: the hint goes ten milliseconds later, before it was seen
     * ("a hint on its way when its reply leaves…"). This page has no shadow root: the words mean nothing else.
     *
     * It also measures a text box of several lines once it is drawn. One that left before that ("a comment on
     * a diff": opened, and sent within a frame or two) has no style to read, and the height of what is gone is NaN.
     */
    'kit-antd': { darkPart: null, ownColours: /ant-btn-color-primary/, noise: /trigger element and popup element should in same shadow root|`NaN` is an invalid value for the `%s` css style property\. height/ },
    /**
     * These two lay a veil on the page behind a dialog and leave it there for a reader: axe measures its words through the veil.
     *
     * Vuetify measures a menu two frames after it opens, to draw where it comes from. One that has left the page by then,
     * with its message, measures nothing: the browser is told `NaN` of an element nobody sees ("a menu that opens as its reply leaves…").
     */
    'kit-vuetify': { axeUnderneath: ['color-contrast'], darkPart: ['class', 'v-theme-provider v-theme--dark'], noise: /Invalid keyframe value for property transform: translate\(NaNpx, NaNpx\)/ },
    'kit-mantine': { axeUnderneath: ['color-contrast'], ownColours: /mantine-Button-root\[data-variant="filled"\]/, noIcons: true, darkPart: null },
};

/** The limits of the kit under test: a project is named `<kit>`, `<kit>-firefox` or `<kit>-webkit`. */
export function limits(): Limits {
    return { ...NONE, ...BY_PROJECT[test.info().project.name.replace(/-(firefox|webkit)$/, '')] };
}
