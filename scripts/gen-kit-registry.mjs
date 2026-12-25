/**
 * The shadcn registry of the chat kits: what `npx shadcn add @aparte/chat-kit` downloads. The files are the ones the
 * example apps run (`apps/examples/kit-shadcn*`), so what a reader installs is what the browser suite tested; nothing
 * is copied by hand. No shadcn command line in the site's build: the three write the same few JSON files.
 *
 *     /r/react/{base,radix}/   shadcn/ui. `nginx.docs.conf` sends `/r/styles/{style}/` to one of them
 *     /r/vue/  /r/svelte/      shadcn-vue, shadcn-svelte: one registry a command line, or a React item would go into a Vue app
 *
 *     /r/start/                no registry: the files a kit of one's own starts from, and its checker, to download
 *
 * Two items each. `chat-kit` is the files, the shadcn components they are made of, and the packages. `chat-kit-file` is
 * the files alone: what takes a new version of a kit without touching a component or a `package.json`.
 *
 * Usage: node scripts/gen-kit-registry.mjs   (the site's `gen` runs it, into apps/docs/public/r)
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inPreMode } from './publishable.mjs';

/**
 * `files`: a file or a folder of the app. `ui`: how it imports the components of shadcn. `rewrite`: what the command
 * line reads in its place, to put the import of the app that installs.
 */
export const KITS = [
    { app: 'kit-shadcn', out: 'react/base', files: ['src/components/aparte-kit.tsx', 'src/components/aparte-kit.css'], ui: '@/components/ui/', schema: 'https://ui.shadcn.com', rewrite: [] },
    { app: 'kit-shadcn-radix', out: 'react/radix', files: ['src/components/aparte-kit.tsx', 'src/components/aparte-kit.css'], ui: '@/components/ui/', schema: 'https://ui.shadcn.com', rewrite: [] },
    { app: 'kit-shadcn-vue', out: 'vue', files: ['src/components/aparte-kit'], ui: '@/components/ui/', schema: 'https://shadcn-vue.com', rewrite: [['@/components/ui/', '@/registry/new-york/ui/']] },
    { app: 'kit-shadcn-svelte', out: 'svelte', files: ['src/lib/components/aparte-kit'], ui: '#lib/components/ui/', schema: 'https://shadcn-svelte.com', rewrite: [['#lib/components/ui/', '$UI$/'], ['#lib/utils.js', '$UTILS$.js']] },
];

/** What the page "Draw the chat with your own components" hands out, by the way it is written: folder → files, in `apps/examples/`. */
export const STARTS = {
    react: ['kit-shadcn/src/start', ['my-kit.tsx']],
    vue: ['kit-shadcn-vue/src/start', ['my-kit.ts', 'MyButton.vue', 'MyField.vue', 'MyDialog.vue']],
    svelte: ['kit-shadcn-svelte/src/lib/start', ['my-kit.ts', 'MyButton.svelte', 'MyField.svelte', 'MyDialog.svelte']],
    angular: ['kit-material/src/start', ['my-kit.ts']],
    html: ['kit-vanilla/src/start', ['my-kit.ts']],
};

const NAME = 'aparte';
const HOMEPAGE = 'https://apartejs.dev';
const IMPORT = /(?:from|import)\s+['"]([^'"]+)['"]/g;
const packageOf = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const write = (file, json) => writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);

/** The two items of a kit, with their files' text. `range` is what follows `@aparte/core@`: `^2`, or `next` before it is out. */
export function itemsOf(kit, root, range) {
    const app = join(root, 'apps/examples', kit.app);
    const paths = kit.files.flatMap((path) => (statSync(join(app, path)).isDirectory() ? readdirSync(join(app, path)).sort().map((name) => `${path}/${name}`) : [path]));
    const used = new Set();
    const files = paths.map((path) => {
        const text = readFileSync(join(app, path), 'utf8').replaceAll('\r\n', '\n');
        for (const [, specifier] of text.matchAll(IMPORT)) used.add(specifier);
        return {
            path, type: 'registry:component',
            // shadcn-svelte alone asks where a file goes.
            ...(kit.out === 'svelte' ? { target: `${basename(dirname(path))}/${basename(path)}` } : {}),
            content: kit.rewrite.reduce((all, [ours, theirs]) => all.replaceAll(ours, theirs), text),
        };
    });
    const ui = [...used].filter((one) => one.startsWith(kit.ui)).map((one) => one.slice(kit.ui.length).split('/')[0]);
    // What a file imports by the name of a package; the framework itself is there already.
    const packages = [...used].filter((one) => !/^[.@#$]\/|^\.|^#/.test(one)).map(packageOf).filter((name) => !['react', 'react-dom', 'vue', 'svelte'].includes(name));
    const item = { type: 'registry:component', files, meta: { contract: Number(/contract: (\d+)/.exec(files.map((file) => file.content).join('\n'))?.[1]) } };
    return [
        {
            name: 'chat-kit', title: 'aparté chat kit', description: "aparté's chat, drawn with your own shadcn components.", ...item,
            dependencies: [...new Set(packages)].sort().map((name) => (name.startsWith('@aparte/') ? `${name}@${range}` : name)),
            registryDependencies: [...new Set(ui)].sort(),
            docs: "Set it once, before the chat is on the page: aparteGlobalConfig.setKit(aparteKit). Load '@aparte/core/styles.css' too.",
        },
        {
            // An empty list, not a missing one: shadcn-svelte asks for it.
            name: 'chat-kit-file', title: 'aparté chat kit, its files alone', description: 'To take a new version of a kit that is installed: no component, no package.', ...item,
            registryDependencies: [],
        },
    ];
}

/** Writes the registry of one kit under `to`, and returns the names of the files. */
export function buildRegistry(kit, root, to, range) {
    const dir = join(to, kit.out);
    mkdirSync(dir, { recursive: true });
    const items = itemsOf(kit, root, range);
    for (const item of items) write(join(dir, `${item.name}.json`), { $schema: `${kit.schema}/schema/registry-item.json`, ...item });
    // The index has the paths without the text: shadcn's directory refuses one that carries it.
    write(join(dir, 'registry.json'), {
        $schema: `${kit.schema}/schema/registry.json`, name: NAME, homepage: HOMEPAGE,
        items: items.map((item) => ({ ...item, files: item.files.map(({ path, type, target }) => ({ path, type, ...(target && { target }) })) })),
    });
    return [...items.map(({ name }) => `${name}.json`), 'registry.json'];
}

/** Every kit, in a folder that holds nothing else. */
export function buildAll(root, to, range = inPreMode(root) ? 'next' : '^2') {
    rmSync(to, { recursive: true, force: true });
    for (const kit of KITS) buildRegistry(kit, root, to, range);
    for (const [way, [folder, files]] of Object.entries(STARTS)) {
        mkdirSync(join(to, 'start', way), { recursive: true });
        for (const file of files) copyFileSync(join(root, 'apps/examples', folder, file), join(to, 'start', way, file));
    }
    copyFileSync(join(root, 'e2e/kit/check.ts'), join(to, 'start/kit-check.ts'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    buildAll(root, join(root, 'apps/docs/public/r'));
    console.log(`[kit-registry] ${KITS.map(({ out }) => out).join(', ')} → apps/docs/public/r/`);
}
