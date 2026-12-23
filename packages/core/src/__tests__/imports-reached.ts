/**
 * What a module loads at run time, all the way down: its relative imports, minus the ones
 * TypeScript erases. For the tests that say what a part of core must not bring with it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '..');

/** The relative specifiers a file loads at run time: what TypeScript erases is left out. */
function valueImports(source: string): string[] {
    const found: string[] = [];
    for (const [, kind, clause, spec] of source.matchAll(/^(import|export)\s+([^;'"]*?)\s*from\s*['"](\.[^'"]+)['"]/gm)) {
        if (/^type\b/.test(clause!)) continue;
        const names = clause!.match(/^\{([\s\S]*)\}$/)?.[1]?.split(',').map((name) => name.trim()).filter(Boolean);
        if (kind === 'import' && names?.length && names.every((name) => name.startsWith('type '))) continue;
        found.push(spec!);
    }
    for (const [, spec] of source.matchAll(/^import\s*['"](\.[^'"]+)['"]/gm)) found.push(spec!);
    return found;
}

/** Every file `entry` loads, itself included, as paths from `src/`. */
export function reachedFrom(entry: string): string[] {
    const seen = new Set<string>();
    const queue = [resolve(SRC, entry)];
    while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        for (const spec of valueImports(readFileSync(file, 'utf8'))) {
            const next = resolve(dirname(file), spec.replace(/\.js$/, '.ts'));
            if (existsSync(next) && next.endsWith('.ts')) queue.push(next);
        }
    }
    return [...seen].map((file) => relative(SRC, file).replace(/\\/g, '/')).sort();
}
