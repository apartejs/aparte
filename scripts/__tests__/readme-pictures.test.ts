/**
 * The pictures of the READMEs live on the site, and a README on npm is never written again.
 *
 * So a picture a README names must be there, light and dark; and the ones the READMEs of 1.x name
 * must stay where they are, looking as 1.x looks, whatever the site shows of 2.0.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const PUBLIC = join(ROOT, 'apps/docs/public');
const READMES = ['README.md', ...globSync('packages/**/README.md', { cwd: ROOT, exclude: (name) => name === 'node_modules' || name === 'dist' })];
const pictures = READMES.flatMap((file) => [...readFileSync(join(ROOT, file), 'utf8').matchAll(/https:\/\/apartejs\.dev\/([\w/-]+\.(?:png|webp|svg))/g)].map((found) => [found[1], file] as const));

/** What the READMEs of 1.21 show, under `public/`. */
const OF_1X = [
    ...['chat', 'chat-dark', 'approval', 'artifacts', 'ask-user', 'chartjs', 'compaction', 'echarts', 'katex', 'marked', 'mermaid', 'model-selector', 'shiki', 'streaming-markdown'].map((name) => `shots/${name}.png`),
    ...['weather', 'product', 'place', 'stock', 'order', 'items', 'stats', 'score', 'plan', 'media', 'link'].map((name) => `cards/${name}.png`),
];

describe('the pictures of the READMEs', () => {
    it('are all on the site', () => {
        expect(pictures.length).toBeGreaterThan(50);
        expect(pictures.filter(([picture]) => !existsSync(join(PUBLIC, picture)))).toEqual([]);
    });

    it('are of this look, and not of 1.x', () => {
        expect(pictures.filter(([picture]) => OF_1X.includes(picture))).toEqual([]);
    });

    it('have the ones of 1.x beside them still', () => {
        expect(OF_1X.filter((picture) => !existsSync(join(PUBLIC, picture)))).toEqual([]);
    });
});
