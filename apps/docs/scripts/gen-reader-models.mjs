/**
 * Fetches the aparte-product-reader models into `src/generated/product-reader/`, for the demo on
 * /models/product-reader/.
 *
 * Why the site serves them itself, when the package downloads them from Hugging Face: the CSP in
 * nginx.docs.conf allows `connect-src 'self'` and the analytics host, nothing else, so a fetch to
 * huggingface.co (and to the CDN it redirects to) is refused in production, while dev, which has
 * no such header, would never show it. Same-origin also keeps the page's promise: the visitor's
 * browser talks to apartejs.dev and to no one else. The page imports the files with `?url`, so
 * Vite copies them under /_astro/ with a hashed name, served with the year-long immutable cache.
 *
 * The files are the package's own: the address and the SHA-256 come from `MODEL_BASE_URL` (a
 * pinned Hugging Face commit, not `main`) and `MODELS` of the installed @aparte/product-reader, so
 * a version bump of the package moves the site's copy with it. A file whose size or hash differs
 * stops the build rather than serve another model, and so does a download that fails: the site
 * already deployed stays up, and the next build tries again. A file already here with the right
 * hash is kept: one download per machine, then dev works offline.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_BASE_URL, MODELS } from '@aparte/product-reader';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../src/generated/product-reader');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(OUT, { recursive: true });
for (const [language, { file, bytes, sha256: expected }] of Object.entries(MODELS)) {
    const path = resolve(OUT, file);
    if (existsSync(path) && sha256(readFileSync(path)) === expected) continue;
    const url = MODEL_BASE_URL + file;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`gen-reader-models: ${url} answered ${response.status}`);
    const body = Buffer.from(await response.arrayBuffer());
    const got = sha256(body);
    if (body.length !== bytes || got !== expected) {
        throw new Error(`gen-reader-models: ${file} is not the package's model (${body.length} bytes, sha256 ${got})`);
    }
    // Written aside, then renamed: an interrupted download never leaves a half file under the name.
    writeFileSync(`${path}.part`, body);
    renameSync(`${path}.part`, path);
    console.log(`gen-reader-models: ${file} (${language}), ${(bytes / 1e6).toFixed(1)} MB, SHA-256 checked`);
}
