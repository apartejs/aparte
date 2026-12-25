#!/usr/bin/env node
/**
 * The built site behind a plain static server: `node tools/serve-site.mjs <folder> <port>`. Not `astro preview`, which
 * loads the site's config, and with it our packages: a job that has only the built pages has none of them.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const root = resolve(process.argv[2]);
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.xml': 'application/xml',
};

createServer((request, response) => {
    const { pathname, search } = new URL(request.url, 'http://localhost');
    let file = join(root, decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + sep)) { response.writeHead(403).end(); return; }
    if (existsSync(file) && statSync(file).isDirectory()) {
        if (!pathname.endsWith('/')) { response.writeHead(301, { location: `${pathname}/${search}` }).end(); return; }
        file = join(file, 'index.html');
    }
    const found = existsSync(file);
    if (!found) file = join(root, '404.html');
    response.writeHead(found ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).on('error', () => response.end()).pipe(response);
}).listen(Number(process.argv[3]));
