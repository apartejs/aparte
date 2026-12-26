/**
 * `vue-tsc` writes `import AparteChat from './components/AparteChat.vue'` in a declaration, beside
 * `AparteChat.vue.d.ts`. TypeScript finds the second from the first under `bundler` alone: under
 * `node16` and `nodenext` the component was `any`, without a word. `.vue.js` is read by the three.
 */
import { globSync, readFileSync, writeFileSync } from 'node:fs';

let addressed = 0;
for (const file of globSync('dist/**/*.d.ts')) {
    const text = readFileSync(file, 'utf8');
    const next = text.replace(/((?:from|import\()\s*['"]\.[^'"]*\.vue)(['"])/g, (_, path, quote) => { addressed++; return `${path}.js${quote}`; });
    if (next !== text) writeFileSync(file, next);
}
if (addressed === 0) {
    console.error('[vue] no import of a `.vue` file in the declarations: what this rewrites is gone, or is written another way.');
    process.exit(1);
}
console.log(`[vue] ${addressed} component type(s) addressed for every moduleResolution`);
