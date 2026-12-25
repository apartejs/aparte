/** The palettes of the kit (`data-aparte-palette`), in the order `/compose/` offers them. */
export const PALETTES = [
    ['catppuccin', 'Catppuccin'], ['nord', 'Nord'], ['dracula', 'Dracula'], ['tokyo-night', 'Tokyo Night'], ['rose-pine', 'Rosé Pine'],
    ['gruvbox', 'Gruvbox'], ['solarized', 'Solarized'], ['slate', 'Slate'], ['sand', 'Sand'], ['forest', 'Forest'],
] as const;

const SHOWN = ['--aparte-bg', '--aparte-surface-2', '--aparte-primary', '--aparte-skin-accent'];
/** Four of its colours by day, and four by night, read from its sheet: a palette is picked by eye. */
export function shades(sheet: string): { light: string[]; dark: string[] } {
    const [light = '', dark = ''] = sheet.split(/^:where\(/m).slice(1);
    const read = (block: string): string[] => SHOWN.map((name) => new RegExp(`${name}:\\s*(#[0-9a-f]{3,8})`, 'i').exec(block)?.[1] ?? '').filter(Boolean);
    return { light: read(light), dark: read(dark) };
}
