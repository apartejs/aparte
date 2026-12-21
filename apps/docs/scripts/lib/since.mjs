/**
 * The "1.20+" badge of a generated table, from the dates in src/data/since.json
 * (written by scripts/since.mjs, never by hand).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinceHtml, sinceLabel } from '../../src/data/since-label.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(resolve(here, path), 'utf8'));

const CORE = readJson('../../../../packages/core/package.json').version;
const dates = new Map(
    Object.entries(readJson('../../src/data/since.json').names).flatMap(([version, keys]) => keys.map((key) => [key, version])),
);

/**
 * ` <span…>1.20+</span>` after a name that arrived after the major's `.0`, else nothing. Nothing
 * either when it came with `owner`, the element whose page already says it.
 */
export function sinceBadge(key, owner) {
    if (owner && dates.get(key) === dates.get(owner)) return '';
    const label = sinceLabel(dates.get(key), CORE);
    return label ? ` ${sinceHtml(label)}` : '';
}

/** The same for an event: the surface keeps the ones with a detail and the ones without apart. */
export const sinceEvent = (name, owner) => sinceBadge(`/events/typed/${name}`, owner) || sinceBadge(`/events/names/${name}`, owner);

/**
 * TypeDoc's Markdown with the badge of each exported value on a line under its heading — never in
 * it, where it would change the anchor. Types have no date: only values are frozen.
 */
export function badgeExports(lines, pkg) {
    let kind = '';
    let inFence = false;
    return lines.flatMap((line) => {
        if (line.startsWith('```')) inFence = !inFence;
        const h = !inFence && /^(##|###) (.*)$/.exec(line);
        if (h && h[1] === '##') kind = h[2];
        if (!h || h[1] === '##' || /^(Interfaces|Type Aliases|Types)$/.test(kind)) return [line];
        const badge = sinceBadge(`/exports/${pkg}/${h[2].replace(/\\/g, '').replace(/\(\)$/, '')}`).trim();
        return badge ? [line, '', badge] : [line];
    });
}

const major = CORE.split('.')[0];
export const SINCE_LEGEND = `A badge such as ${sinceHtml(`${major}.4+`)} beside a name is the release it arrived in. A name without one has been there since ${major}.0.`;
