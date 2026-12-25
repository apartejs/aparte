/**
 * A skin is a set of values under a name, `data-aparte-skin="ocean"`, on the page, the chat or a
 * box between them; a palette, `data-aparte-palette="nord"`, is its colours alone. Two things in the
 * sheets make room for them, in core's and in the kit's:
 *
 *   • the layer of derived values is computed again on the element that carries it, so a skin that
 *     changes a surface changes what is worked out from it;
 *   • the system's dark values weigh nothing once a skin is on the page: what the skin says wins,
 *     and what it leaves out goes dark. One that is light alone wears the light theme beside it.
 *
 * What a browser makes of it is in `e2e/tests/skins.spec.ts`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { styleDirs } from './read-stylesheet.js';

const themes = styleDirs().map((dir) => ({ dir: dir.endsWith(join('kit', 'src', 'styles')) ? 'the kit' : 'core', css: readFileSync(join(dir, 'theme.css'), 'utf8').replace(/\/\*[^]*?\*\//g, '') }));

it('both packages are read', () => { expect(themes.map((t) => t.dir).sort()).toEqual(['core', 'the kit']); });

describe.each(themes)('$dir', ({ css }) => {
    it('anchors every derived layer on the element that carries a skin, or a palette', () => {
        const lists = [...css.matchAll(/([^{}]*:where\(\[data-aparte-chat\]\)[^{}]*)\{/g)].map((m) => m[1]!);
        expect(lists.length).toBeGreaterThan(1);
        for (const list of lists) for (const worn of ['skin', 'palette']) expect(list).toContain(`:where([data-aparte-${worn}])`);
    });

    it("lets a skin or a palette win over the system's dark values, which stay for what it leaves out", () => {
        const media = /@media \(prefers-color-scheme: dark\)\s*\{([^{]*)\{/.exec(css)![1]!.split(',\n').map((s) => s.trim());
        expect(media).toEqual([
            'html:not([data-aparte-theme], [data-aparte-skin], [data-aparte-palette])',
            ':where(html:is([data-aparte-skin], [data-aparte-palette]):not([data-aparte-theme]))',
            ':host(:not([data-aparte-theme]))',
        ]);
    });
});
