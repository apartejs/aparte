#!/usr/bin/env node
/*
 * On 0.x, what breaks is a minor. `changeset version` does not read it so: a package whose peer
 * range core leaves (2.0.0 out of `>=1.21.0 <2.0.0`) is raised by a major, and `@aparte/react-native`
 * came out at 1.0.0, which `check-major` then refuses.
 *
 * Right after `changeset version`, this gives each such package the minor it asked for, in its
 * manifest and wherever a changelog names it. A package that is not on 0.x is left alone: its new
 * major is a decision, raised in OWN_NUMBERS (./publishable.mjs).
 *
 * Usage (part of `pnpm version-packages`, on the tree the version commit is made from):
 *   node scripts/settle-own-numbers.mjs
 */
import { execFileSync } from 'node:child_process';
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OWN_NUMBERS, onTheirOwn } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

for (const { name, version, dir } of onTheirOwn(root)) {
    if (OWN_NUMBERS[name] !== 0 || version.startsWith('0.')) continue;
    // The number it had: the last commit's, since a version commit is not made yet.
    const before = JSON.parse(execFileSync('git', ['show', `HEAD:${dir}/package.json`], { cwd: root, encoding: 'utf8', windowsHide: true })).version;
    const [, minor, patch, pre] = /^0\.(\d+)\.(\d+)(-.+)?$/.exec(before);
    // A pre-release already carries the minor it leads to: 0.1.0-next.0, then 0.1.0-next.1, then 0.1.0.
    const settled = `0.${pre && patch === '0' ? minor : Number(minor) + 1}.0${/-.+$/.exec(version)?.[0] ?? ''}`;

    const manifest = join(root, dir, 'package.json');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(`"version": "${version}"`, `"version": "${settled}"`));
    for (const file of globSync('{apps,e2e,packages}/**/CHANGELOG.md', { cwd: root, exclude: (path) => /node_modules|dist/.test(path) })) {
        const text = readFileSync(join(root, file), 'utf8');
        let next = text.replaceAll(`${name}@${version}`, `${name}@${settled}`);
        if (resolve(root, file) === join(root, dir, 'CHANGELOG.md')) next = next.replace(`\n## ${version}\n`, `\n## ${settled}\n`);
        if (next !== text) writeFileSync(join(root, file), next);
    }
    console.log(`[settle-own-numbers] ${name}: ${before} -> ${settled}, where changesets wrote ${version}.`);
}
