/**
 * The shadcn registry of the chat kits, from the example apps to the address a reader types.
 */
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KITS, STARTS, buildAll } from '../gen-kit-registry.mjs';
import { registryFile } from '../registry-routes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
interface Item { $schema: string; name: string; dependencies?: string[]; registryDependencies: string[]; files: { path: string; content?: string; target?: string }[]; meta: { contract: number } }
let to = '';
const read = (path: string): Item => JSON.parse(readFileSync(join(to, path), 'utf8')) as Item;
const text = (item: Item): string => item.files.map((file) => file.content).join('\n');

beforeAll(() => {
    to = mkdtempSync(join(tmpdir(), 'aparte-registry-'));
    buildAll(root, to, '^2');
});
afterAll(() => rmSync(to, { recursive: true, force: true }));

describe.each(KITS.map(({ out, app }) => ({ out, app })))('$out', ({ out, app }) => {
    it('asks for every component its files import, and for no other', () => {
        const kit = read(`${out}/chat-kit.json`);
        const imported = [...text(kit).matchAll(/['"](?:@\/components\/ui|@\/registry\/new-york\/ui|\$UI\$)\/([\w-]+)/g)].map(([, name]) => name);
        expect(imported.length).toBeGreaterThan(8);
        expect(kit.registryDependencies).toEqual([...new Set(imported)].sort());
    });

    it('asks for every package its files import, aparté’s on the major this registry is for', () => {
        const { dependencies = [], ...kit } = read(`${out}/chat-kit.json`);
        const wrapper = out.startsWith('react') ? 'react' : out;
        expect(dependencies).toEqual(expect.arrayContaining(['@aparte/core@^2', `@aparte/${wrapper}@^2`]));
        const known = new Set([...dependencies.map((name) => name.replace(/@\^2$/, '')), 'react', 'react-dom', 'vue', 'svelte']);
        const imported = [...text(kit as Item).matchAll(/(?:from|import)\s+['"]((?:@[\w-]+\/)?[\w-]+)/g)].map(([, name]) => name!);
        expect(imported.filter((name) => !known.has(name))).toEqual([]);
        // A component of the registry brings its own packages: the kit names none of the app's tools.
        expect(dependencies.join(' ')).not.toMatch(/tailwind|vite|shadcn/);
    });

    it('names nothing of this repository, and every import leads to a file of the kit', () => {
        const kit = read(`${out}/chat-kit.json`);
        expect(text(kit)).not.toMatch(/apps\/examples|workspace:|e2e\//);
        const names = kit.files.map((file) => file.path.split('/').at(-1)!.replace(/\.(ts|tsx)$/, ''));
        const local = [...text(kit).matchAll(/['"]\.\/([\w.-]+)['"]/g)].map(([, name]) => name!.replace(/\.js$/, ''));
        expect(local.filter((name) => !names.includes(name))).toEqual([]);
    });

    it('chat-kit-file holds the same files, and asks for nothing', () => {
        const [kit, file] = [read(`${out}/chat-kit.json`), read(`${out}/chat-kit-file.json`)];
        expect(file.files).toEqual(kit.files);
        expect(file.dependencies).toBeUndefined();
        expect(file.registryDependencies).toEqual([]);
    });

    it('says the contract the files were written for, in full', () => {
        const kit = read(`${out}/chat-kit.json`);
        expect(kit.meta.contract).toBe(1);
        expect(text(kit)).toMatch(/contract: 1,/);
    });

    it('its index lists the two, without the text of their files', () => {
        const index = JSON.parse(readFileSync(join(to, out, 'registry.json'), 'utf8')) as { name: string; items: Item[] };
        expect(index.name).toBe('aparte');
        expect(index.items.map(({ name }) => name)).toEqual(['chat-kit', 'chat-kit-file']);
        expect(JSON.stringify(index)).not.toContain('"content"');
    });

    it('wears the one stylesheet of the shadcn kits', () => {
        const sheet = (of: string): string | undefined => read(`${of}/chat-kit.json`).files.find(({ path }) => path.endsWith('.css'))?.content;
        expect(sheet(out)).toBe(sheet('react/base'));
        expect(app).toMatch(/^kit-shadcn/);
    });
});

describe('what a kit of one’s own starts from', () => {
    it.each(Object.entries(STARTS))('%s: every file is there, and imports nothing of this repository', (way, [, files]) => {
        for (const file of files) {
            const written = readFileSync(join(to, 'start', way, file), 'utf8');
            const imported = [...written.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(([, name]) => name!);
            expect(imported.filter((name) => !/^(\.\/My\w+|@aparte\/(core|react|vue|svelte|angular)(\/kit)?|react|react-dom|vue|svelte|@angular\/[\w-]+)/.test(name)), file).toEqual([]);
        }
    });
    it('the checker comes with them, on core alone', () => {
        const checker = readFileSync(join(to, 'start/kit-check.ts'), 'utf8');
        expect([...checker.matchAll(/^} from '([^']+)'|^import .*from '([^']+)'/gm)].map(([, a, b]) => a ?? b)).toEqual(['@aparte/core', '@aparte/core/kit']);
    });
});

describe('the addresses, as nginx.docs.conf reads them', () => {
    const conf = readFileSync(join(root, 'nginx.docs.conf'), 'utf8');
    it.each([
        // What the command line of shadcn/ui asks for: `{style}` is the library its app was made with, then a look.
        ['/r/styles/base-nova/chat-kit.json', '/r/react/base/chat-kit.json'],
        ['/r/styles/base-vega/chat-kit-file.json', '/r/react/base/chat-kit-file.json'],
        ['/r/styles/radix-nova/chat-kit.json', '/r/react/radix/chat-kit.json'],
        ['/r/styles/radix-luma/registry.json', '/r/react/radix/registry.json'],
        // The names of before the libraries were chosen: all Radix.
        ['/r/styles/new-york/chat-kit.json', '/r/react/radix/chat-kit.json'],
        ['/r/styles/new-york-v4/chat-kit.json', '/r/react/radix/chat-kit.json'],
        ['/r/styles/default/chat-kit.json', '/r/react/radix/chat-kit.json'],
        ['/r/vue/chat-kit.json', '/r/vue/chat-kit.json'],
        ['/r/svelte/chat-kit.json', '/r/svelte/chat-kit.json'],
        ['/next/r/styles/base-nova/chat-kit.json', '/next/r/react/base/chat-kit.json'],
        ['/next/r/styles/radix-nova/chat-kit.json', '/next/r/react/radix/chat-kit.json'],
        // No kit is written on React Aria: a 404, and not a file that does not compile.
        ['/r/styles/aria-nova/chat-kit.json', null],
        ['/r/styles/ui-sdk-nova/chat-kit.json', null],
        ['/r/styles/defaults/chat-kit.json', null],
    ])('%s', (asked, file) => {
        const got = registryFile(conf, asked);
        if (file === null) expect(existsSync(join(to, (got ?? '').replace(/^\/r\//, '')))).toBe(false);
        else {
            expect(got).toBe(file);
            expect(existsSync(join(to, file.replace(/^(\/next)?\/r\//, '')))).toBe(true);
        }
    });
});
