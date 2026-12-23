/**
 * The config is read by everything, so what it loads, everything loads.
 *
 * It took one transport class from the transport barrel. The barrel reaches the server handler,
 * the handler took one helper from the stream adapter, and the adapter loads the renderers, which
 * read the config: a cycle that put the transcript's drawing behind every import of the config.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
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

function reachedFrom(entry: string): string[] {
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

describe('what the config loads', () => {
    it('no renderer, no client, no server handler', () => {
        const files = reachedFrom('config/aparte-config.ts');
        expect(files.length, 'the reader of imports went blind').toBeGreaterThan(8);
        expect(files.filter((file) => /^(renderers|client)\/|^transport\/agent-handler\.ts$/.test(file))).toEqual([]);
    });
});
