/** The two sheets of 1.x: core's own, whole, under the kit's name, and a skin that changes nothing. */
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const core = createRequire(import.meta.url).resolve('@aparte/core/package.json').replace(/package\.json$/, 'dist/index.css');

mkdirSync(at('../dist/skins'), { recursive: true });
copyFileSync(core, at('../dist/index.css'));
copyFileSync(at('../src/styles/skins/classic.css'), at('../dist/skins/classic.css'));
