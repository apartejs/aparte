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
    /** A menu may scroll inside the chat's own clip instead of leaving it. */
    menuKeepsToTheClip: boolean;
    /** Tabs that do not all fit are turned over with two arrows, so one of them may be cut. */
    tabsArePaged: boolean;
    /** A kit of classes has no component of its own, so nothing in it can read what the app provides. */
    drawsByClass: boolean;
}

const NONE: Limits = { clicksOutside: [], axeUnderneath: [], menuKeepsToTheClip: false, tabsArePaged: false, drawsByClass: false };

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
    'kit-bootstrap': { drawsByClass: true },
    'kit-daisyui': { drawsByClass: true },
    'kit-tailwind': { drawsByClass: true },
    /** These two lay a veil on the page behind a dialog and leave it there for a reader: axe measures its words through the veil. */
    'kit-vuetify': { axeUnderneath: ['color-contrast'] },
    'kit-mantine': { axeUnderneath: ['color-contrast'] },
};

/** The limits of the kit under test: a project is named `<kit>`, `<kit>-firefox` or `<kit>-webkit`. */
export function limits(): Limits {
    return { ...NONE, ...BY_PROJECT[test.info().project.name.replace(/-(firefox|webkit)$/, '')] };
}
