/** Reading a menu's entries. Apart from `menu.ts`, so a row of actions without a menu does not bring one. */
import type { MenuBody, MenuEntry } from './contract.js';

/** An entry by its id, whatever it is in. */
export function entryOf(entries: readonly MenuEntry[] | null, id: string): Exclude<MenuEntry, { kind: 'separator' | 'group' }> | null {
    for (const e of entries ?? []) {
        if ((e.kind === 'item' || e.kind === 'sub') && e.id === id) return e;
        const inside = e.kind === 'group' || e.kind === 'sub' ? entryOf(e.entries, id) : null;
        if (inside) return inside;
    }
    return null;
}

/** Choosing it leaves the menu open. */
export const keepsOpen = (menu: MenuBody | null | undefined, id: string): boolean => {
    const e = entryOf(menu?.entries ?? null, id);
    return e?.kind === 'item' && e.keepOpen;
};
