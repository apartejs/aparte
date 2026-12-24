/**
 * An app's lines, bundled the way an app bundles them: from the PUBLISHED files, each package
 * resolved through its own exports map. Shared by the scripts that judge what a consumer gets
 * (`check-size-budget`, `check-node-import`), so the two cannot disagree about what that is.
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishable } from './publishable.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Resolve `@aparte/*` from the app's own lines; a package's own imports resolve from its folder.
 * `core`, when given, is the source of what `@aparte/core` stands for, in the app and the packages.
 */
const published = (core) => ({
    name: 'published-packages',
    setup(build) {
        const dirs = new Map(publishable(root).map((pkg) => [pkg.name, join(root, pkg.dir)]));
        if (core !== undefined) {
            build.onResolve({ filter: /^@aparte\/core$/ }, () => ({ path: 'core', namespace: 'core' }));
            build.onLoad({ filter: /.*/, namespace: 'core' }, () => ({ contents: core, resolveDir: root, loader: 'js' }));
        }
        build.onResolve({ filter: /^@aparte\// }, (args) => {
            const dir = dirs.get(args.path.split('/').slice(0, 2).join('/'));
            // A package may import itself by name, so its own directory answers for its map.
            if (args.pluginData?.published || args.importer !== '<stdin>' || !dir) return undefined;
            return build.resolve(args.path, { kind: args.kind, resolveDir: dir, pluginData: { published: true } });
        });
    },
});

/** Bundle `source` with esbuild. `options` go to esbuild; nothing is written to disk. */
export function bundlePublished(source, { core, plugins = [], ...options } = {}) {
    // Core's own copy of esbuild: the repo root declares none, and nothing else here needs one.
    const esbuild = createRequire(join(root, 'packages/core/package.json'))('esbuild');
    return esbuild.build({
        stdin: { contents: source, resolveDir: root, loader: 'js' },
        bundle: true, format: 'esm', target: 'es2022', outdir: 'out', write: false, metafile: true, absWorkingDir: root,
        // The repo's tsconfig maps the packages to their source; an app has no such map.
        tsconfigRaw: '{}',
        plugins: [published(core), ...plugins],
        loader: { '.css': 'empty' }, logLevel: 'silent',
        ...options,
    });
}
