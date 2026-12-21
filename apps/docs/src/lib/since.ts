/** The "1.20+" badge of a page and of a section, for the site's own components. */
import type { CollectionEntry } from 'astro:content';
import dates from '../data/since.json';
import { sinceLabel } from '../data/since-label.mjs';
import { CORE_VERSION } from './facts';

/** `1.20+`, or null when the version is no news to a reader of this major. */
export const labelOf = (since: string | undefined): string | null => sinceLabel(since, CORE_VERSION);

const releaseOf = (key: string): string | undefined =>
    Object.entries(dates.names).find(([, keys]) => (keys as string[]).includes(key))?.[0];

/** What the page says, else the release of the element it documents first. */
export function pageLabel({ since, catalog }: CollectionEntry<'docs'>['data']): string | null {
    const element = catalog?.claims.elements[0];
    return labelOf(since ?? (element && releaseOf(`/elements/${element}/package`)));
}
