const SHOWN = ['--aparte-bg', '--aparte-surface-2', '--aparte-primary', '--aparte-skin-accent'];
/** Four of its colours by day, and four by night, read from its sheet: a palette is picked by eye. */
export function shades(sheet: string): { light: string[]; dark: string[] } {
    const [light = '', dark = ''] = sheet.split(/^:where\(/m).slice(1);
    const read = (block: string): string[] => SHOWN.map((name) => new RegExp(`${name}:\\s*(#[0-9a-f]{3,8})`, 'i').exec(block)?.[1] ?? '').filter(Boolean);
    return { light: read(light), dark: read(dark) };
}
