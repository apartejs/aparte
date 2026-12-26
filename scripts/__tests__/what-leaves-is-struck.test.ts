/**
 * What leaves in 2.0 is struck through in the editor of who imports it, and what replaces it is not. Asked of TypeScript's
 * language service, as an editor does, on the declarations each package publishes: run after a build.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ts = createRequire(join(root, 'package.json'))('typescript') as typeof import('typescript');

/** The names an editor strikes through in `import { …names } from 'from'`, written in the package at `dir`, with the notice of each. */
function struck(dir: string, from: string, names: string[]): Record<string, string> {
    const file = join(root, dir, '__an-app.ts');
    const source = `import { ${names.join(', ')} } from '${from}';\nexport { ${names.map((name) => name.replace(/^type /, '')).join(', ')} };\n`;
    const snapshot = (path: string) => (resolve(path) === file ? source : existsSync(path) ? readFileSync(path, 'utf8') : undefined);
    const service = ts.createLanguageService({
        getScriptFileNames: () => [file],
        getScriptVersion: () => '1',
        getScriptSnapshot: (path) => { const text = snapshot(path); return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text); },
        getCurrentDirectory: () => join(root, dir),
        getCompilationSettings: () => ({ module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, strict: true, skipLibCheck: true, types: [] }),
        getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
        fileExists: (path) => snapshot(path) !== undefined,
        readFile: (path) => snapshot(path),
        directoryExists: ts.sys.directoryExists,
        getDirectories: ts.sys.getDirectories,
        realpath: ts.sys.realpath,
    });
    // A name the package does not have is no name: the test would pass on nothing.
    expect(service.getSemanticDiagnostics(file).map((one) => ts.flattenDiagnosticMessageText(one.messageText, ' ')), from).toEqual([]);
    const said: Record<string, string> = {};
    for (const one of service.getSuggestionDiagnostics(file)) {
        if (!one.reportsDeprecated) continue;
        const name = source.slice(one.start, one.start! + one.length!).replace(/^type /, '');
        // Where the editor leads on a click: the notice itself. A hover shows it for a declaration, not for a name exported again.
        const at = one.relatedInformation?.[0];
        said[name] = at?.file ? at.file.text.slice(at.start, at.start! + at.length!) : '';
    }
    return said;
}

const FOUR = ['AparteOptgroup', 'AparteOption', 'AparteProgressSpinner', 'AparteSelect'];
const TYPES = ['AparteOptgroupAttributes', 'AparteOptgroupToggleEventDetail', 'AparteOptionAttributes', 'AparteProgressSpinnerAttributes', 'AparteSelectAttributes', 'AparteSelectChangeDetail'];
const typed = (names: string[]) => names.map((name) => `type ${name}`);

describe('what leaves in 2.0', () => {
    for (const [dir, from, leaves, stays, instead] of [
        ['packages/core', '@aparte/core', [...FOUR, ...typed(TYPES)], ['AparteChat', 'AparteIcon', 'type AparteIconAttributes'], '@aparte/kit'],
        ['packages/wrappers/react', '@aparte/react', [...FOUR, ...typed(FOUR.map((name) => `${name}Props`))], ['type AparteConversationListProps', 'AparteChat', 'AparteConversationList', 'createAparteElement'], 'createAparteElement('],
        ['packages/wrappers/angular', '@aparte/angular', FOUR.map((name) => `${name}Directive`), ['AparteChatComponent', 'AparteSuggestionsDirective'], 'CUSTOM_ELEMENTS_SCHEMA'],
        ['packages/wrappers/svelte', '@aparte/svelte', ['AparteChat', 'AparteUi', 'createAparteChat', 'createConversationManager', 'type AparteChatStore'], ['createAparteClient'], '@aparte/svelte/runes'],
    ] as const) {
        it(`${from}: ${leaves.map((name) => name.replace(/^type /, '')).join(', ')}`, () => {
            const said = struck(dir, from, [...leaves, ...stays]);
            expect(Object.keys(said).sort()).toEqual(leaves.map((name) => name.replace(/^type /, '')).sort());
            // Each notice says when, and what to write.
            for (const [name, notice] of Object.entries(said)) {
                expect(notice, name).toContain('2.0');
                expect(notice, name).toContain(instead);
            }
        }, 60_000);
    }

    it('and what replaces it is not', () => {
        expect(struck('packages/plugins/kit', '@aparte/kit', [...FOUR, ...typed(TYPES), 'selectElement', 'setupAparteKit'])).toEqual({});
        expect(struck('packages/wrappers/svelte', '@aparte/svelte/runes', ['AparteChat', 'AparteUi', 'createConversations'])).toEqual({});
    }, 60_000);
});
