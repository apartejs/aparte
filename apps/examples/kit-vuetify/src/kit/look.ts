/** aparté's words, said in Vuetify's: colours, variants, sizes, and the icons of Material Design. */
import { defineComponent, h, nextTick, type Component } from 'vue';
import * as mdi from '@mdi/js';
import type { AparteIconProvider } from '@aparte/core';
import type { ActionItem, Emphasis, IconName, Size, Tone } from '@aparte/core/kit';
import { useRoleSlot } from '@aparte/vue/kit';

/** What a button is told of an action, and nothing more: what a component does not know lands on its element. */
export const told = ({ label, icon, iconOnly, tone, pressed, disabled }: ActionItem) => ({
    label,
    icon,
    iconOnly,
    tone,
    pressed,
    disabled,
});

export const color = (tone: Tone, emphasis: Emphasis = 'quiet'): string | undefined =>
    tone === 'danger' ? 'error' : tone === 'neutral' ? (emphasis === 'solid' ? 'primary' : undefined) : tone;
/** The same as words, on a ground of the page: the chat's inks, which come from your colours and can be read. */
export const ink = (tone: Tone): string | undefined =>
    tone === 'neutral' ? undefined : `var(--aparte-${tone === 'danger' ? 'error' : tone}-ink)`;
export const variant = { quiet: 'text', soft: 'tonal', solid: 'flat' } as const;
export const size = { sm: 'small', md: 'default', lg: 'large' } as const satisfies Record<Size, string>;
export const density = { sm: 'compact', md: 'comfortable', lg: 'default' } as const satisfies Record<Size, string>;

const GLYPHS: Record<string, string> = {
    copy: mdi.mdiContentCopy,
    check: mdi.mdiCheck,
    send: mdi.mdiArrowUp,
    'regenerate-with': mdi.mdiAutorenew,
    error: mdi.mdiAlertCircle,
    expand: mdi.mdiChevronDown,
    collapse: mdi.mdiChevronUp,
    maximize: mdi.mdiFullscreen,
    minimize: mdi.mdiFullscreenExit,
    terminal: mdi.mdiConsole,
    paperclip: mdi.mdiPaperclip,
    image: mdi.mdiImage,
    file: mdi.mdiFile,
    scrollDown: mdi.mdiArrowDown,
    retry: mdi.mdiRefresh,
    edit: mdi.mdiPencil,
    thumbUp: mdi.mdiThumbUpOutline,
    thumbDown: mdi.mdiThumbDownOutline,
    prevBranch: mdi.mdiChevronLeft,
    nextBranch: mdi.mdiChevronRight,
    tool: mdi.mdiWrench,
    close: mdi.mdiClose,
    stop: mdi.mdiStop,
    pause: mdi.mdiPause,
    info: mdi.mdiInformationOutline,
    archive: mdi.mdiArchiveOutline,
    unarchive: mdi.mdiArchiveArrowUpOutline,
    download: mdi.mdiDownload,
    more: mdi.mdiDotsHorizontal,
    pin: mdi.mdiPinOutline,
    folder: mdi.mdiFolderOutline,
    trash: mdi.mdiTrashCanOutline,
    menu: mdi.mdiMenu,
    alertTriangle: mdi.mdiAlertOutline,
    messageSquare: mdi.mdiMessageOutline,
    newChat: mdi.mdiSquareEditOutline,
    subagent: mdi.mdiFileTreeOutline,
};
const drawn =
    (path: string, more = '') =>
    (): string =>
        `<svg class="aparte-icon${more}" viewBox="0 0 24 24" fill="currentColor"><path d="${path}"/></svg>`;
/** The same for the few icons the chat draws itself: aparteGlobalConfig.setIconProvider(materialIcons). An icon left out is aparté's. */
export const materialIcons: AparteIconProvider = {
    ...Object.fromEntries(Object.entries(GLYPHS).map(([name, path]) => [name, drawn(path)])),
    loading: drawn(mdi.mdiLoading, ' aparte-icon-spin'),
};
/** One component an SVG: a new one at each drawing takes the icon from under the pointer, and the click is lost. */
const own = new Map<string, Component>();
/** Material's icon of a name; for a name the app registered with aparté, the app's own SVG. */
export function useGlyph(): (name: IconName | null) => string | Component | undefined {
    const slot = useRoleSlot();
    return (name) => {
        if (!name) return undefined;
        const known = GLYPHS[name.replace(/^custom:/, '')];
        // `svg:` says it is a path: without it, an app whose icons are a font (`npm create vuetify`) reads a class name.
        if (known) return `svg:${known}`;
        const svg = slot.icon(name);
        if (svg && !own.has(svg))
            own.set(
                svg,
                defineComponent(() => () => h('span', { class: 'v-icon__svg', innerHTML: svg })),
            );
        return own.get(svg);
    };
}

/** The focus on what opens: Vuetify keeps it hidden, and so without a focus, until it is placed. */
export function focusSoon(find: () => HTMLElement | null | undefined, tries = 12): void {
    const el = find();
    el?.focus({ preventScroll: true });
    if (tries && (!el || (el.getRootNode() as Document | ShadowRoot).activeElement !== el))
        requestAnimationFrame(() => focusSoon(find, tries - 1));
}

/** After a choice what is open leaves at once: Vuetify's exit is a script's, which starts a frame later. */
export function cutExit(layer: HTMLElement, open: () => boolean): void {
    void nextTick(() =>
        requestAnimationFrame(() => {
            if (!open())
                for (const exit of layer.getAnimations({ subtree: true }))
                    if (exit.effect?.getComputedTiming().endTime !== Infinity) exit.finish();
        }),
    );
}

/**
 * An Escape that closes something of ours is ours alone: neither the app nor a dialog around hears it. One that cancels a
 * word being composed is the word's, and closes nothing: Safari sends it afterwards, with 229 and no `isComposing`.
 */
export function escape(event: KeyboardEvent, close: () => void): void {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    close();
}
