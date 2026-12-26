/**
 * The page of the kits to copy names everything their files import: a reader copies them, types the
 * line of their library, and builds. What the example app has besides, nobody told them to install.
 */
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
/** What an app of the library has already, or got from the step before on the page. */
const THERE: Record<string, RegExp> = {
    mui: /^(react(-dom)?|@aparte\/.*|@mui\/material|@emotion\/(react|styled))$/,
    antd: /^(react(-dom)?|@aparte\/.*|antd)$/,
    mantine: /^(react(-dom)?|@aparte\/.*|@mantine\/(core|hooks))$/,
    vuetify: /^(vue|@aparte\/.*|vuetify)$/,
};
const NAMED: Record<string, string> = { mui: 'MUI', antd: 'Ant Design', mantine: 'Mantine', vuetify: 'Vuetify' };
const page = read('apps/docs/src/content/docs/guides/kits.mdx');
const needs = page.slice(page.indexOf('## What each one needs'), page.indexOf('## Tailwind, and your own colours'));

describe.each(Object.keys(THERE))('the kit for %s', (kit) => {
    const files = globSync(`apps/examples/kit-${kit}/src/kit/*.{ts,tsx,vue}`, { cwd: ROOT });
    const taken = new Set(files.flatMap((file) => [...read(file).matchAll(/from '([^'./][^']*)'/g)].map((found) => /^(?:@[^/]+\/)?[^/]+/.exec(found[1]!)![0])));
    const row = needs.split('\n').find((line) => line.startsWith(`| ${NAMED[kit]} |`))!;

    it('says what to install besides the library, and the types of what has none', () => {
        expect(taken.size, 'the files were read').toBeGreaterThan(3);
        const { devDependencies: dev } = JSON.parse(read(`apps/examples/kit-${kit}/package.json`)) as { devDependencies: Record<string, string> };
        const besides = [...taken].filter((name) => !THERE[kit]!.test(name));
        const wanted = besides.flatMap((name) => [name, ...(dev[`@types/${name}`] ? [`@types/${name}`] : [])]);
        const said = [...row.matchAll(/npm install ([^`]+)`/g)].flatMap((found) => found[1]!.split(' '));
        expect(wanted.filter((name) => !said.includes(name))).toEqual([]);
    });
});
