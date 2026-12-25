/** What the package ships is one file, and its order is the cascade: `src/styles/bundle.css`. */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
const imports = [...readFileSync(at('styles/bundle.css'), 'utf8').matchAll(/^@import '([^']+)';$/gm)].map((m) => m[1]!);

it("puts core's sheet after the recipes: a rule of the chat wins a tie with the one it dresses", () => {
    expect(imports.at(-2)).toBe('@aparte/core/styles.css');
    expect(imports.at(-1), 'and the signature over the chat').toBe('./signature.css');
    expect(imports[0]).toBe('./theme.css');
});

it('holds every sheet of the package, but the skins and the palettes, which an app picks one by one', () => {
    const sheets = readdirSync(at('styles'), { recursive: true, encoding: 'utf8' }).map((file) => file.replaceAll('\\', '/'))
        .filter((file) => file.endsWith('.css') && file !== 'bundle.css' && !/^(skins|palettes)\//.test(file));
    expect(imports.filter((file) => file.startsWith('./')).map((file) => file.slice(2)).sort()).toEqual(sheets.sort());
});

it('is loaded by its name: the module imports no sheet, which would come after core’s in development', () => {
    const sources = readdirSync(at(''), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts') && !file.includes('__tests__'));
    expect(sources.length).toBeGreaterThan(8);
    for (const file of sources) expect(readFileSync(at(file), 'utf8').replace(/\/\*[^]*?\*\//g, ''), file).not.toMatch(/import[^;]*\.css/);
});
