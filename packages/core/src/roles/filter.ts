import type { SelectGroup } from './contract.js';
import { foldText } from '../utils/fold.js';

/** The groups a search leaves, for a kit whose library has no search of its own: accents and case ignored. */
export function filterGroups(groups: readonly SelectGroup[], query: string): readonly SelectGroup[] {
    const words = foldText(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return groups;
    return groups.flatMap((g) => {
        const options = g.options.filter((o) => {
            const text = foldText(`${o.label} ${o.description ?? ''} ${g.label ?? ''}`);
            return words.every((w) => text.includes(w));
        });
        return options.length ? [{ ...g, open: true, options }] : [];
    });
}
