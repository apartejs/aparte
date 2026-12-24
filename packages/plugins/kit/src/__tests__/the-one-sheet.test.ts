/** What the package ships is one file, and its order is the cascade: `src/styles/bundle.css`. */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
const imports = [...readFileSync(at('styles/bundle.css'), 'utf8').matchAll(/^@import '([^']+)';$/gm)].map((m) => m[1]!);

it("ends with core's sheet: a rule of the chat wins a tie with the recipe it dresses", () => {
    expect(imports.at(-1)).toBe('@aparte/core/styles.css');
    expect(imports[0]).toBe('./theme.css');
});

it('holds every sheet of the package, but the skins, which an app picks one by one', () => {
    const sheets = readdirSync(at('styles'), { recursive: true, encoding: 'utf8' }).map((file) => file.replaceAll('\\', '/'))
        .filter((file) => file.endsWith('.css') && file !== 'bundle.css' && !file.startsWith('skins/'));
    expect(imports.slice(0, -1).map((file) => file.slice(2)).sort()).toEqual(sheets.sort());
});

it('is loaded by its name: the module imports no sheet, which would come after core’s in development', async () => {
    expect(Object.keys(await import('../index.js'))).toEqual([]);
    expect(readFileSync(at('index.ts'), 'utf8').replace(/\/\*[^]*?\*\//g, '')).not.toMatch(/import/);
});
