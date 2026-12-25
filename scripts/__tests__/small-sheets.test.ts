/**
 * A plugin that puts its own sheet on the page (`import css from './x.css?raw'`) carries it in its
 * JavaScript, where no bundler of an app touches it: what the build does not take out, every visitor
 * downloads. Its comments are for who reads the source.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { smallSheets } from '../small-sheets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SHEET = `/* Why the line is this high. */
.aparte-x {
    /* two spaces */
    color: var(--aparte-text);
    &:hover { color: color-mix(in srgb, red 20%, transparent); }
}
@media (prefers-reduced-motion: reduce) { .aparte-x { transition: none; } }
`;

it('publishes the rules of a raw sheet, and none of its comments', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aparte-sheet-'));
    try {
        writeFileSync(join(dir, 'x.css'), SHEET);
        writeFileSync(join(dir, 'index.js'), "import css from './x.css?raw';\nexport default css;\n");
        const [out] = await build({
            root: dir, configFile: false, logLevel: 'silent', plugins: [smallSheets()],
            build: { write: false, minify: false, target: 'es2022', lib: { entry: join(dir, 'index.js'), formats: ['es'], fileName: 'index' } },
        }) as unknown as { output: { code: string }[] }[];
        const { default: css } = await import(`data:text/javascript,${encodeURIComponent(out!.output[0]!.code)}`) as { default: string };
        expect(css).not.toContain('/*');
        expect(css.length).toBeLessThan(SHEET.length * 0.75);
        // Written as the source has it: nothing is lowered for a browser 2.0 does not serve.
        expect(css).toContain('&:hover');
        expect(css).toContain('color-mix(in srgb,red 20%,transparent)');
        expect(css).toContain('prefers-reduced-motion');
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('is in the build of every plugin that carries a sheet', () => {
    const plugins = join(root, 'packages/plugins');
    const carries = readdirSync(plugins).filter((name) => readdirSync(join(plugins, name, 'src'), { recursive: true, encoding: 'utf8' })
        .some((file) => /\.ts$/.test(file) && !/\.d\.ts$|\.test\.ts$/.test(file) && /from '[^']+\.css\?raw'/.test(readFileSync(join(plugins, name, 'src', file), 'utf8'))));
    expect(carries.length).toBeGreaterThan(5);
    for (const name of carries) expect(readFileSync(join(plugins, name, 'vite.config.ts'), 'utf8'), name).toContain('plugins: [smallSheets()]');
});
