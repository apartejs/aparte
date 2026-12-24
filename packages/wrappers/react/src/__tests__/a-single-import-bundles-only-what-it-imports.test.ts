// @vitest-environment node
/**
 * An app pays for the exports it imports.
 *
 * The main entry is ONE file, so `sideEffects: false` cannot drop a module of it: the app's
 * bundler prunes statement by statement, and can only drop `<AparteChat>` (and the event table
 * behind its props) when defining it touches nothing. A module-level
 * `AparteChat.displayName = …` is a side effect that keeps it. So the package is built with its
 * own config and a bundler reads that output, as an app's does.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

// esbuild is Vite's own dependency: reached through it, not declared by this package.
interface Esbuild {
    build(options: Record<string, unknown>): Promise<{ outputFiles: { text: string }[] }>;
}
interface EsbuildPlugin {
    name: string;
    setup(b: {
        onResolve(options: { filter: RegExp }, callback: (args: { path: string }) => { path: string; namespace: string }): void;
        onLoad(options: { filter: RegExp; namespace: string }, callback: (args: { path: string }) => { contents: string; loader: string; resolveDir: string }): void;
    }): void;
}
const esbuild = createRequire(createRequire(import.meta.url).resolve('vite'))('esbuild') as Esbuild;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** What the build wrote, by file name. */
let shipped = new Map<string, string>();

beforeAll(async () => {
    const env = process.env['NODE_ENV'];
    try {
        const result = await build({
            root,
            configFile: resolve(root, 'vite.config.ts'),
            logLevel: 'silent',
            mode: 'production',
            build: { write: false, sourcemap: false },
        });
        const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
        shipped = new Map(outputs.flatMap((o) => ('code' in o ? [[o.fileName, o.code]] : [])));
    } finally {
        if (env === undefined) delete process.env['NODE_ENV'];
        else process.env['NODE_ENV'] = env;
    }
}, 120_000);

/** A stand-in for `@aparte/core/elements`: every name the package takes from it, as a function that says it. */
function elements(): string {
    const named = /import \{([^}]*)\} from "@aparte\/core\/elements"/.exec(shipped.get('index.js')!);
    if (!named) throw new Error('nothing is imported from @aparte/core/elements');
    return named[1]!.split(',').map((one) => one.trim()).filter(Boolean).map((one) => `export function ${one}() { console.log('kept:${one}'); }`).join('\n');
}

async function bundle(names: string): Promise<string> {
    const result = await esbuild.build({
        stdin: { contents: `import { ${names} } from 'aparte-react'; console.log(${names});`, resolveDir: root, loader: 'js' },
        bundle: true,
        write: false,
        format: 'esm',
        treeShaking: true,
        external: ['react', 'react-dom', 'react/jsx-runtime', '@aparte/core'],
        logLevel: 'silent',
        plugins: [<EsbuildPlugin>{
            name: 'shipped',
            setup(b) {
                b.onResolve({ filter: /^aparte-react$/ }, () => ({ path: 'index.js', namespace: 'shipped' }));
                // Core's entry, one function an element: esbuild keeps every name of an import it
                // leaves outside, so what an app would keep of it shows only when it is read.
                b.onResolve({ filter: /^@aparte\/core\/elements$/ }, () => ({ path: 'elements', namespace: 'elements' }));
                b.onLoad({ filter: /.*/, namespace: 'elements' }, () => ({ contents: elements(), loader: 'js', resolveDir: root }));
                b.onResolve({ filter: /^\.\// }, ({ path }) => ({ path: path.slice(2), namespace: 'shipped' }));
                b.onLoad({ filter: /.*/, namespace: 'shipped' }, ({ path }) => ({ contents: shipped.get(path)!, loader: 'js', resolveDir: root }));
            },
        }],
    });
    return result.outputFiles[0]!.text;
}

/** What `<AparteChat>` leaves in a bundle: its root marker, and the event table behind its props. */
const holdsChat = (code: string): boolean => code.includes('data-aparte-chat') || code.includes('aparte-feedback-reason');

describe('a bundle of one import from @aparte/react', () => {
    it('holds <AparteChat> when it is the import', async () => {
        expect(holdsChat(await bundle('AparteChat'))).toBe(true);
    });

    it('does not hold <AparteChat> for useAparteEvent alone', async () => {
        expect(holdsChat(await bundle('useAparteEvent'))).toBe(false);
    });

    it('does not hold <AparteChat> for AparteConversationList alone', async () => {
        expect(holdsChat(await bundle('AparteConversationList'))).toBe(false);
    });

    it('defines the element of each component it holds, and no other', async () => {
        const defined = async (name: string): Promise<string[]> => [...(await bundle(name)).matchAll(/kept:(\w+)/g)].map((m) => m[1]!);
        expect(await defined('AparteConversationList')).toEqual(['defineConversationList']);
        expect(await defined('AparteLauncher')).toEqual(['defineLauncher']);
        // The chat's own come with core's root.
        expect(await defined('AparteChat')).toEqual([]);
        expect(await defined('useAparteEvent')).toEqual([]);
    });
});
