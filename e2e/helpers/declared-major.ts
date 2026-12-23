/**
 * The major a bench declares for a framework, read from its own `package.json` — which is where
 * the docs read the versions they print as tested.
 *
 * Two Angular benches run over one set of sources, and what tells them apart is the Angular each
 * resolves (the `paths` of their tsconfig). A path that stops matching falls back to the copy
 * beside the shared sources, so the second bench would run the first one's Angular and stay
 * green: the specs hold what runs to what is declared.
 */
import { readFileSync } from 'node:fs';

/** `declaredMajor('ssr/angular22', '@angular/core')` → `'22'`; `dir` is from `e2e/`. */
export function declaredMajor(dir: string, dependency: string): string {
    const manifest = JSON.parse(readFileSync(new URL(`../${dir}/package.json`, import.meta.url), 'utf8')) as {
        dependencies?: Record<string, string>;
    };
    const major = /\d+/.exec(manifest.dependencies?.[dependency] ?? '')?.[0];
    if (!major) throw new Error(`${dir}/package.json declares no ${dependency}`);
    return major;
}
