/**
 * What `/compose/` lets a person set. Each one exists in the library: the page writes it on a real chat (stage.ts), and
 * prints the line an app would write (code.ts).
 */
import { inkOn } from './colour';
import { KIT_IDS, type KitId } from './kits';

export const COLOURS = {
    ground: { group: 'Surfaces', name: 'Background', to: '--aparte-bg' },
    raised: { group: 'Surfaces', name: 'Cards', to: '--aparte-surface-1' },
    hollow: { group: 'Surfaces', name: 'Fills', to: '--aparte-surface-2' },
    line: { group: 'Surfaces', name: 'Lines', to: '--aparte-border' },
    text: { group: 'Text', name: 'Text', to: '--aparte-text' },
    quiet: { group: 'Text', name: 'Quieter text', to: '--aparte-text-muted' },
    accent: { group: 'Accent', name: 'Accent', to: '--aparte-primary' },
    onAccent: { group: 'Accent', name: 'On the accent', to: '--aparte-on-primary' },
    second: { group: 'Accent', name: 'Second accent', to: '--aparte-skin-accent' },
    question: { group: 'Pieces', name: 'A question', to: '--aparte-message-content-bg-user' },
    questionText: { group: 'Pieces', name: 'Its words', to: '--aparte-message-content-text-user' },
    box: { group: 'Pieces', name: 'Message box', to: '--aparte-input-bg' },
    code: { group: 'Pieces', name: 'Code', to: '--aparte-code-bg' },
} as const;
export type Colour = keyof typeof COLOURS;
export type Light = 'light' | 'dark';
/** `#rrggbb` for each colour set, and nothing for one left to the look. */
export type Colours = Partial<Record<Colour, string>>;

export interface Settings {
    /** Whose components draw the buttons, menus and fields. */
    kit: KitId;
    /** `data-aparte-skin`; '' is aparté's own look. */
    skin: string;
    /** `data-aparte-palette`; '' leaves the look its own colours. */
    palette: string;
    theme: 'light' | 'dark' | 'system';
    /** The colours set by day, and by night: a look has two. */
    light: Colours;
    dark: Colours;
    /** The face of the text; '' is the look's own. */
    font: '' | 'page' | 'serif' | 'rounded' | 'mono';
    corners: 'square' | 'soft' | 'round';
    spacing: 'tight' | 'regular' | 'airy';
    text: 'small' | 'regular' | 'large';
    composer: 'inline' | 'stacked' | 'dock';
    attach: boolean;
    placeholder: string;
    messages: 'reply' | 'bubbles' | 'log';
    /** Where a question stands in `reply`: the two others say it themselves. */
    side: 'end' | 'start';
    name: boolean;
    avatar: boolean;
    copy: boolean;
    retry: boolean;
    edit: boolean;
    feedback: boolean;
    fold: boolean;
    /** The commands an agent runs, in a pane beside the chat. */
    terminal: boolean;
    centre: boolean;
    welcome: string;
}

export const DEFAULTS: Settings = {
    kit: 'aparte', skin: '', palette: '', theme: 'light', light: {}, dark: {}, font: '', corners: 'soft', spacing: 'regular', text: 'regular',
    composer: 'inline', attach: false, placeholder: '', messages: 'reply', side: 'end', name: true, avatar: false,
    copy: false, retry: false, edit: false, feedback: false, fold: false, terminal: false, centre: true, welcome: 'What can I help with?',
};

/** Where most chats begin. A start sets how the chat works, and leaves its look alone. */
export const STARTS = {
    chat: { name: 'Chat', line: 'Its steps in one line, and buttons under each reply', sets: { messages: 'reply', composer: 'stacked', attach: true, copy: true, retry: true, edit: true, feedback: true, fold: true, terminal: false, welcome: 'What can I help with?' } },
    agent: { name: 'Agent', line: 'Every step in view, and its commands beside', sets: { messages: 'log', composer: 'stacked', attach: false, copy: false, retry: false, edit: false, feedback: false, fold: false, terminal: true, welcome: 'What should I work on?' } },
} as const satisfies Record<string, { name: string; line: string; sets: Partial<Settings> }>;
export type Start = keyof typeof STARTS;
/** A start is on while everything it sets is as it set it. */
export const isOn = (start: Start, s: Settings): boolean => Object.entries(STARTS[start].sets).every(([key, value]) => s[key as keyof Settings] === value);

/** The settings aparté's look answers. With the app's own components, the app's theme decides them. */
export const OF_OUR_LOOK = ['skin', 'palette', 'light', 'dark', 'font', 'corners', 'spacing', 'text'] as const satisfies readonly (keyof Settings)[];

const FACES = {
    page: 'inherit', serif: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif",
    rounded: "ui-rounded, 'SF Pro Rounded', Quicksand, Nunito, system-ui, sans-serif", mono: "ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace",
} as const;

/** The variables of the settings but for the colours, and nothing for one left as it comes. */
export function variables(s: Settings): Record<string, string> {
    const ours = s.kit === 'aparte';
    return {
        ...(ours && s.font ? { '--aparte-font-family': FACES[s.font] } : {}),
        ...(ours && s.corners !== 'soft' ? { '--aparte-radius-unit': s.corners === 'square' ? '1px' : '5px' } : {}),
        ...(ours && s.spacing !== 'regular' ? { '--aparte-space-unit': s.spacing === 'tight' ? '1.6px' : '2.4px' } : {}),
        ...(ours && s.text !== 'regular' ? { '--aparte-font-scale': s.text === 'small' ? '1' : '1.25' } : {}),
        ...(s.side === 'start' && s.messages === 'reply' ? { '--aparte-message-user-align': 'flex-start', '--aparte-message-user-direction': 'row', '--aparte-message-user-header': 'flex', '--aparte-message-user-max-width': '100%' } : {}),
        ...(s.name ? {} : { '--aparte-message-assistant-header': 'none' }),
    };
}

/** The variables of the colours set for a light. */
export function colours(s: Settings, light: Light): Record<string, string> {
    if (s.kit !== 'aparte') return {};
    const set = Object.entries(s[light]) as [Colour, string][];
    return Object.fromEntries(set.flatMap(([name, value]) => [
        [COLOURS[name].to, value],
        ...(name === 'accent' ? [['--aparte-primary-hover', `color-mix(in srgb, ${value} 84%, ${light === 'dark' ? 'white' : 'black'})`]] : []),
        // A look tells day from night by this number: a dark ground in its day has to say so.
        ...(name === 'ground' && (inkOn(value) === '#ffffff') !== (light === 'dark') ? [['--aparte-ink-l', light === 'dark' ? '0.4' : '0.85']] : []),
        // The skins take it from the text; aparté's own look says it.
        ...(name === 'quiet' && !s.skin ? [['--aparte-neutral', value]] : []),
    ]));
}
/**
 * The sheet an app writes for them. On the root, so the menus and the dialogs have them too, and on the chat, where some
 * skins say a colour of their own.
 */
export function colourSheet(s: Settings): string {
    const chats = ':is(aparte-chat, [data-aparte-chat])';
    const block = (on: string, values: Record<string, string>, pad = ''): string => `${pad}${on},\n${pad}${on} ${chats} {\n${Object.entries(values).map(([name, value]) => `${pad}  ${name}: ${value};`).join('\n')}\n${pad}}`;
    // The page says its light, or the machine does: never one's colours in the other's.
    return (['light', 'dark'] as const).map((light) => [light, colours(s, light)] as const).filter(([, set]) => Object.keys(set).length).map(([light, set]) => (s.theme === 'system'
        ? `@media (prefers-color-scheme: ${light}) {\n${block(':root', set, '  ')}\n}`
        : block(`[data-aparte-theme="${light}"]`, set))).join('\n\n');
}

export const ACTIONS = ['copy', 'retry', 'edit', 'feedback'] as const;
export const actions = (s: Settings): (typeof ACTIONS)[number][] => ACTIONS.filter((name) => s[name]);

/** The address holds what differs from the start, so a page can be sent to somebody. */
export function toQuery(s: Settings): string {
    const query = new URLSearchParams();
    for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) {
        const value = s[key];
        // `light=ground-f3f1f8.text-1f1a2b`
        if (typeof value === 'object') { if (Object.keys(value).length) query.set(key, Object.entries(value).map(([name, hex]) => `${name}-${hex.slice(1)}`).join('.')); } else if (value !== DEFAULTS[key]) query.set(key, String(value));
    }
    return query.toString();
}
const ALLOWED: Partial<Record<keyof Settings, readonly string[]>> = {
    kit: KIT_IDS, theme: ['light', 'dark', 'system'], corners: ['square', 'soft', 'round'], spacing: ['tight', 'regular', 'airy'],
    text: ['small', 'regular', 'large'], composer: ['inline', 'stacked', 'dock'], messages: ['reply', 'bubbles', 'log'], side: ['end', 'start'],
    font: ['page', 'serif', 'rounded', 'mono'],
};
/** An address is somebody else's text: a value the page does not offer is left out. `skins` and `palettes`: the ids it has. */
export function fromQuery(text: string, skins: readonly string[], palettes: readonly string[] = []): Settings {
    const query = new URLSearchParams(text), read: Record<string, unknown> = { ...DEFAULTS };
    for (const [key, start] of Object.entries(DEFAULTS)) {
        const given = query.get(key);
        if (given === null) continue;
        if (typeof start === 'boolean') read[key] = given === 'true';
        else if (key === 'light' || key === 'dark') read[key] = Object.fromEntries(given.split('.').map((one) => /^([a-zA-Z]+)-([0-9a-f]{6})$/i.exec(one)).filter((m) => m !== null && Object.hasOwn(COLOURS, m[1]!)).map((m) => [m![1], `#${m![2]!.toLowerCase()}`]));
        else if (key === 'skin' || key === 'palette') read[key] = (key === 'skin' ? skins : palettes).includes(given) ? given : start;
        else if (key === 'placeholder' || key === 'welcome') read[key] = given.slice(0, 60);
        else if (ALLOWED[key as keyof Settings]?.includes(given)) read[key] = given;
    }
    return read as unknown as Settings;
}
