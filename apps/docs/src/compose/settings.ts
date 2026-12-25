/**
 * What `/compose/` lets a person set. Each one exists in the library: the page writes it on a real chat (stage.ts), and
 * prints the line an app would write (code.ts).
 */
export interface Settings {
    /** Whose components draw the buttons, menus and fields. */
    kit: 'aparte' | 'shadcn' | 'material';
    /** `data-aparte-skin`; '' is aparté's own look. */
    skin: string;
    theme: 'light' | 'dark' | 'system';
    /** `#rrggbb`, or '' for the colour of the look. */
    accent: string;
    corners: 'square' | 'soft' | 'round';
    spacing: 'tight' | 'regular' | 'airy';
    text: 'small' | 'regular' | 'large';
    composer: 'inline' | 'stacked';
    attach: boolean;
    placeholder: string;
    side: 'end' | 'start';
    name: boolean;
    avatar: boolean;
    copy: boolean;
    retry: boolean;
    edit: boolean;
    feedback: boolean;
    fold: boolean;
    centre: boolean;
    welcome: string;
}

export const DEFAULTS: Settings = {
    kit: 'aparte', skin: '', theme: 'light', accent: '', corners: 'soft', spacing: 'regular', text: 'regular',
    composer: 'inline', attach: false, placeholder: '', side: 'end', name: true, avatar: false,
    copy: false, retry: false, edit: false, feedback: false, fold: false, centre: true, welcome: 'What can I help with?',
};

/** The settings aparté's look answers. With the app's own components, the app's theme decides them. */
export const OF_OUR_LOOK = ['skin', 'accent', 'corners', 'spacing', 'text'] as const satisfies readonly (keyof Settings)[];

/** The variables of the settings, and nothing for one left as it comes. */
export function variables(s: Settings): Record<string, string> {
    const ours = s.kit === 'aparte';
    return {
        ...(ours && s.accent ? { '--aparte-primary': s.accent, '--aparte-primary-hover': `color-mix(in srgb, ${s.accent} 82%, black)` } : {}),
        ...(ours && s.corners !== 'soft' ? { '--aparte-radius-unit': s.corners === 'square' ? '1px' : '5px' } : {}),
        ...(ours && s.spacing !== 'regular' ? { '--aparte-space-unit': s.spacing === 'tight' ? '1.6px' : '2.4px' } : {}),
        ...(ours && s.text !== 'regular' ? { '--aparte-font-scale': s.text === 'small' ? '1' : '1.25' } : {}),
        ...(s.side === 'start' ? { '--aparte-message-user-align': 'flex-start', '--aparte-message-user-direction': 'row', '--aparte-message-user-header': 'flex', '--aparte-message-user-max-width': '100%' } : {}),
        ...(s.name ? {} : { '--aparte-message-assistant-header': 'none' }),
    };
}

export const ACTIONS = ['copy', 'retry', 'edit', 'feedback'] as const;
export const actions = (s: Settings): (typeof ACTIONS)[number][] => ACTIONS.filter((name) => s[name]);

/** The address holds what differs from the start, so a page can be sent to somebody. */
export function toQuery(s: Settings): string {
    const query = new URLSearchParams();
    for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) if (s[key] !== DEFAULTS[key]) query.set(key, String(s[key]));
    return query.toString();
}
const ALLOWED: Partial<Record<keyof Settings, readonly string[]>> = {
    kit: ['aparte', 'shadcn', 'material'], theme: ['light', 'dark', 'system'], corners: ['square', 'soft', 'round'], spacing: ['tight', 'regular', 'airy'],
    text: ['small', 'regular', 'large'], composer: ['inline', 'stacked'], side: ['end', 'start'],
};
/** An address is somebody else's text: a value the page does not offer is left out. `skins`: the ids it has. */
export function fromQuery(text: string, skins: readonly string[]): Settings {
    const query = new URLSearchParams(text), read: Record<string, unknown> = { ...DEFAULTS };
    for (const [key, start] of Object.entries(DEFAULTS)) {
        const given = query.get(key);
        if (given === null) continue;
        if (typeof start === 'boolean') read[key] = given === 'true';
        else if (key === 'accent') read[key] = /^#[0-9a-f]{6}$/i.test(given) ? given : start;
        else if (key === 'skin') read[key] = skins.includes(given) ? given : start;
        else if (key === 'placeholder' || key === 'welcome') read[key] = given.slice(0, 60);
        else if (ALLOWED[key as keyof Settings]?.includes(given)) read[key] = given;
    }
    return read as unknown as Settings;
}
