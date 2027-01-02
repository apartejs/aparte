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

/**
 * The events of the plugins, which the frozen surface does not hold: dated here by hand, with the
 * release the plugin first sent them in.
 */
const PLUGIN_EVENTS = {
    'aparte-artifact-open': '1.0',
    'aparte-card-action': '1.0',
    'aparte-card-change': '1.0',
    'aparte-artifact-change': '1.2',
    'aparte-artifact-panel-close': '1.2',
    'aparte-artifact-version-change': '1.2',
    'aparte-subagent-end': '1.6',
    'aparte-subagent-start': '1.6',
    'aparte-diff-comment': '1.7',
    'aparte-subagent-open': '1.7',
    'aparte-subagent-view-close': '1.7',
    'aparte-diff-hunk-action': '1.20',
    'aparte-shell-link': '2.0',
};
for (const [name, version] of Object.entries(PLUGIN_EVENTS)) dates.set(`/events/${name}`, version);
const frozen = new Set(Object.values(readJson('../../src/data/frozen-surface.json').events).flat());

/** The same for an event. One of a plugin with no date is refused: with no badge, the page would say it was always there. */
export function sinceEvent(name, owner) {
    const key = `/events/${name}`;
    if (!dates.has(key) && !frozen.has(name)) {
        throw new Error(`[since] ${name} has no release: add it to PLUGIN_EVENTS in apps/docs/scripts/lib/since.mjs, with the version that will ship it.`);
    }
    return sinceBadge(key, owner);
}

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
