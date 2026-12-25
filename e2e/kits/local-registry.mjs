/**
 * One small server that stands for two others, on this machine alone:
 *
 *   /npm/   npm, for `@aparte/*` and nothing else: this checkout's packages, packed as a release packs them
 *   /r/     the site, for the shadcn registry of the kits, by the rule of `nginx.docs.conf`
 *
 * Nothing is published anywhere: a package is asked for, and the file `pnpm pack` made is what comes.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { publishable } from '../../scripts/publishable.mjs';
import { registryFile } from '../../scripts/registry-routes.mjs';

const exec = promisify(execFile);

/** Packs what `names` asks for, and all it needs of ours; `name → { manifest, file, bytes }`. */
async function pack(root, to, names) {
    const known = new Map(publishable(root).map((pkg) => [pkg.name, pkg]));
    const wanted = new Set(names);
    // A set is walked to its end, what is added on the way included.
    for (const name of wanted) {
        const pkg = known.get(name);
        if (!pkg) throw new Error(`${name} is no package of this repository`);
        const { exports: entries } = JSON.parse(readFileSync(join(root, pkg.dir, 'package.json'), 'utf8'));
        // Every file an entry names, and not the folder alone: a build under way would be packed without its types.
        const missing = JSON.stringify(entries).match(/\.\/dist\/[^"*]+(?=")/g)?.find((file) => !existsSync(join(root, pkg.dir, file)));
        if (missing || !existsSync(join(root, pkg.dir, 'dist'))) throw new Error(`${name} is not built${missing ? `, ${missing} is missing` : ''}: pnpm exec nx build ${name}`);
        for (const one of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies })) if (known.has(one)) wanted.add(one);
    }
    mkdirSync(to, { recursive: true });
    return new Map(await Promise.all([...wanted].map(async (name) => {
        const into = join(to, name.replace(/[@/]/g, '_'));
        mkdirSync(into);
        // A shell for Windows, whose pnpm is a script; the one path in it is quoted.
        await exec('pnpm', ['pack', '--pack-destination', process.platform === 'win32' ? `"${into}"` : into], { cwd: join(root, known.get(name).dir), shell: process.platform === 'win32', windowsHide: true });
        const [file] = readdirSync(into);
        // `workspace:*` is written as the version by `pnpm pack`: that is the manifest an app reads.
        const { stdout } = await exec('tar', ['-xzOf', file, 'package/package.json'], { cwd: into, windowsHide: true });
        return [name, { manifest: JSON.parse(stdout), file, bytes: readFileSync(join(into, file)) }];
    })));
}

/** Starts the server; `{ url, npmrc, close }`. `registry`: the folder of the shadcn registry. */
export async function serve({ root, work, names, registry }) {
    const packed = await pack(root, join(work, 'packed'), names);
    const conf = readFileSync(join(root, 'nginx.docs.conf'), 'utf8');
    const asked = [];
    let url = '';
    const packument = ({ manifest, file, bytes }) => ({
        name: manifest.name,
        // Both tags: before 2.0 is out the registry of the kits asks for `next`, and after, for `^2`.
        'dist-tags': { latest: manifest.version, next: manifest.version },
        versions: { [manifest.version]: { ...manifest, dist: {
            tarball: `${url}/npm/-/${createHash('sha1').update(bytes).digest('hex')}/${file}`,
            integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
        } } },
    });
    const server = createServer((request, response) => {
        const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
        const send = (status, type, body) => { asked.push(`${status} ${path}`); response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }); response.end(body); };
        if (path.startsWith('/npm/-/')) {
            const found = [...packed.values()].find(({ file }) => path.endsWith(`/${file}`));
            return found ? send(200, 'application/octet-stream', found.bytes) : send(404, 'application/json', '{}');
        }
        if (path.startsWith('/npm/')) {
            const found = packed.get(path.slice('/npm/'.length));
            return found ? send(200, 'application/json', JSON.stringify(packument(found))) : send(404, 'application/json', '{"error":"not found"}');
        }
        const file = join(registry, registryFile(conf, path).replace(/^\/r\//, ''));
        return path.startsWith('/r/') && existsSync(file) ? send(200, 'application/json', readFileSync(file)) : send(404, 'text/plain', 'no such file');
    });
    await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
    url = `http://127.0.0.1:${server.address().port}`;
    return { url, asked, npmrc: `@aparte:registry=${url}/npm/\n`, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}
