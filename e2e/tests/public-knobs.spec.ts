/**
 * A public setting always sets something. The look of the 2.0 changes the VALUE of a setting, in the
 * block where core declares it, and never writes the property in its place: a chat an app had dressed
 * with our variables keeps its dress.
 *
 * `public-knobs.json` is the list of the names that moved one box before that look came in, written by
 * `tools/public-knobs.mjs --write`. A name leaves it when it leaves the frozen surface, or with its
 * reason in `RETIRED`.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { frozenNames, knobsThatAct } from '../tools/public-knobs.mjs';
import { coreInPage } from '../tools/scenes.mjs';

const packages = fileURLToPath(new URL('../../packages', import.meta.url));
const listed = JSON.parse(readFileSync(fileURLToPath(new URL('./public-knobs.json', import.meta.url)), 'utf8')) as { acted: string[] };

/** Names nothing has read since the 1.x: they leave with the 2.0. */
const UNREAD = [
    '--aparte-elic-dismiss-room', '--aparte-error-border-soft', '--aparte-info-surface', '--aparte-radius-input-footer', '--aparte-status-bg', '--aparte-success-border', '--aparte-warning-surface',
];

/** Acted before, and has nothing left to set: why. */
const RETIRED: Record<string, string> = {
    '--aparte-elic-dismiss-room': 'a question and its corner share a row of a grid: neither keeps room for the other',
};

test('every public setting is read by a sheet or a file of the packages', () => {
    const files = readdirSync(packages, { recursive: true, encoding: 'utf8' }).map((file) => file.replaceAll('\\', '/'))
        .filter((file) => /\.(css|ts|tsx|vue|svelte)$/.test(file) && !/(^|\/)(node_modules|dist|__tests__)\/|\.test\./.test(file));
    expect(files.length, 'the packages are read').toBeGreaterThan(400);
    const text = files.map((file) => readFileSync(path.join(packages, file), 'utf8').replace(/\/\*[^]*?\*\//g, '')).join('\n');
    const read = new Set([...text.matchAll(/var\(\s*(--aparte-[\w-]+)|['"`](--aparte-[\w-]+)['"`]/g)].map((m) => m[1] ?? m[2]!));
    expect(frozenNames().filter((name) => !read.has(name))).toEqual([...UNREAD].sort());
});

for (const [look, skin] of [['with the signature', undefined], ['without it', 'none']] as const) {
    test(`every public setting still sets something, ${look}`, async ({ browser, browserName }) => {
        // Three hundred settings, one by one: what a sheet reads is the same in every engine, and one of them says it.
        test.skip(browserName !== 'chromium', 'read in Chromium');
        test.setTimeout(120_000);
        const js = await coreInPage(), sheet = readFileSync(path.join(packages, 'plugins/kit/dist/index.css'), 'utf8');
        const names = listed.acted.filter((name) => frozenNames().includes(name) && !RETIRED[name]);
        expect(names.length).toBeGreaterThan(300);
        const acted = await knobsThatAct({ open: () => browser.newPage({ viewport: { width: 1000, height: 800 }, reducedMotion: 'reduce' }), js, sheet, names, skin });
        expect(names.filter((name) => !acted.has(name)), 'settings that set nothing any more').toEqual([]);
    });
}
