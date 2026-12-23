/** The built packages a breakage page is made of: this checkout's, or a published release's. */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '../..');
export const esbuild = createRequire(path.join(root, 'packages/core/package.json'))('esbuild');

const HERE = {
    core: 'packages/core', engine: 'packages/engine', react: 'packages/wrappers/react',
    'plugin-storage-idb': 'packages/plugins/storage-idb', 'plugin-streaming-markdown': 'packages/plugins/streaming-markdown',
};

/** The `dist` of each package, by name. */
export function builds(names, version) {
    if (version && !/^[\w.-]+$/.test(version)) throw new Error(`not a version: ${version}`);
    let at = root;
    if (version) {
        at = mkdtempSync(path.join(tmpdir(), `aparte-${version}-`));
        const npm = (command) => execSync(`npm ${command}`, { cwd: at, windowsHide: true, stdio: 'ignore' });
        npm('init -y');
        npm(`install --ignore-scripts --no-audit --no-fund --legacy-peer-deps ${names.map((name) => `@aparte/${name}@${version}`).join(' ')}`);
    }
    return Object.fromEntries(names.map((name) => {
        const dir = `${at}/${version ? `node_modules/@aparte/${name}` : HERE[name]}/dist`;
        if (!existsSync(dir)) throw new Error(`${dir} is missing${version ? ` (${readdirSync(at)})` : ': run pnpm build'}`);
        return [name, dir];
    }));
}

/** The value after `--name` on the command line. */
export const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at === -1 ? undefined : process.argv[at + 1]; };
