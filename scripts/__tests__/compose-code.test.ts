/**
 * The code `/compose/` prints is code somebody pastes: it parses in its own language, and every name in it is one of ours.
 * What it draws is seen in a browser (e2e/tests-site/compose.spec.ts).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FRAMEWORKS, SPEAKS, files, type Framework } from '../../apps/docs/src/compose/code';
import { contrast, inkOn, matching } from '../../apps/docs/src/compose/colour';
import { KIT_IDS, kitOf } from '../../apps/docs/src/compose/kits';
import { colourSheet, COLOURS, DEFAULTS, fromQuery, toQuery, variables, type Settings } from '../../apps/docs/src/compose/settings';

const EVERYTHING: Settings = {
    kit: 'aparte', skin: 'neon', theme: 'dark', light: { ground: '#fff7ed' }, dark: { accent: '#1d4ed8', raised: '#101820', question: '#22303c' }, font: 'mono', corners: 'round', spacing: 'airy', text: 'large', composer: 'stacked', attach: true,
    placeholder: 'Say "hi" to {me} & <you>', side: 'start', name: false, avatar: true, copy: true, retry: true, edit: true, feedback: true, fold: true, centre: true, welcome: 'A "welcome" for {you} & <me>',
};
const CASES: Settings[] = [DEFAULTS, ...KIT_IDS.map((kit) => ({ ...EVERYTHING, kit })), { ...DEFAULTS, welcome: '', centre: false }];
const all = CASES.flatMap((settings) => SPEAKS[settings.kit].map((framework) => [`${framework}, ${toQuery(settings).slice(0, 40) || 'as it comes'}`, framework, settings] as const));
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
/** What an engine would run: the scripts of a file, whatever it is written in. */
const scripts = (name: string, code: string): string[] => (/\.(tsx?|js)$/.test(name) ? [code] : [...code.matchAll(/<script[^>]*>\n([^]*?)<\/script>/g)].map((m) => m[1]!));

/** The kits of `guides/kits-to-copy`. The two others have an installer of their own. */
const NEW = new Set<string>(KIT_IDS.filter((id) => !['aparte', 'shadcn', 'material'].includes(id)));

describe('the code of a composed chat', () => {
    it.each(all)('%s: parses', (_name, framework, settings) => {
        for (const { name, code } of files(framework as Framework, settings, 'https://example.test')) {
            for (const script of scripts(name, code)) {
                const { diagnostics } = ts.transpileModule(script, { fileName: name.endsWith('x') ? 'a.tsx' : 'a.ts', reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve, experimentalDecorators: true } });
                expect((diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')), `${name}\n${script}`).toEqual([]);
            }
        }
    });

    it.each(KIT_IDS.filter((id) => id !== 'aparte'))('%s: gives the file it imports, and where to copy it from', (id) => {
        const kit = kitOf(id)!;
        expect(existsSync(new URL(`../../apps/examples/${kit.from}`, import.meta.url)), kit.from).toBe(true);
        const source = readdirSync(new URL(`../../apps/examples/${kit.from}/`, import.meta.url)).filter((file) => /\.tsx?$/.test(file)).map((file) => read(`apps/examples/${kit.from}/${file}`)).join('\n');
        expect(source).toMatch(new RegExp(`export const ${kit.exports}\\b`));
        // What it imports besides the app's own library, its framework and aparté: said where it is installed.
        const folder = readdirSync(new URL(`../../apps/examples/${kit.from}/`, import.meta.url)).filter((file) => /\.(tsx?|vue)$/.test(file) && !kit.from.includes('/ui'));
        const every = folder.map((file) => read(`apps/examples/${kit.from}/${file}`)).join('\n');
        const packages = new Set([...every.matchAll(/from '((?:@[\w-]+\/)?[\w-]+)/g)].map((m) => m[1]!));
        const own = [/^@aparte\//, /^(react|react-dom|vue)$/, /^@?(antd|vuetify)$/, /^@mui\/material$/, /^@emotion\/react$/, /^@mantine\/core$/];
        if (NEW.has(id)) expect([...packages].filter((name) => !own.some((one) => one.test(name))).sort()).toEqual([...(kit.needs ?? [])].sort());
        if (kit.also) {
            const [, name, file] = /import \{ (\w+) \} from '\.\/([\w-]+)'/.exec(kit.also.import)!;
            expect(read(`apps/examples/${kit.from}/${file}.ts`)).toMatch(new RegExp(`export const ${name}\\b`));
        }
        for (const framework of SPEAKS[id]) {
            const written = files(framework, { ...DEFAULTS, kit: id }, 'https://example.test').map(({ code }) => code).join('\n');
            expect(written, framework).toContain(`import { ${kit.exports} } from './aparte-kit'`);
            expect(written, framework).toContain(`setKit(${kit.exports})`);
            expect(written, framework).toContain(kit.from);
            for (const name of kit.needs ?? []) expect(written.split('\n')[0], framework).toContain(name);
        }
    });

    it('uses names of the library alone', () => {
        const config = readdirSync(new URL('../../packages/core/src/config/', import.meta.url)).filter((file) => file.endsWith('.ts')).map((file) => read(`packages/core/src/config/${file}`)).join('\n'), sheets = read('packages/core/src/styles/theme.css'), chat = read('packages/core/src/components/chat/aparte-chat.ts');
        const text = all.flatMap(([, framework, settings]) => files(framework as Framework, settings, '')).map(({ code }) => code).join('\n');
        const methods = new Set([...text.matchAll(/aparteGlobalConfig\.(\w+)\(/g)].map((m) => m[1]!));
        expect(methods.size).toBeGreaterThan(4);
        for (const method of methods) expect(config, method).toMatch(new RegExp(`^    ${method}\\(`, 'm'));
        for (const name of [...Object.keys(variables(EVERYTHING)), ...Object.values(COLOURS).map(({ to }) => to)]) expect(sheets, name).toContain(name);
        for (const attribute of ['composer-layout', 'center-empty', 'attachments', 'placeholder']) expect(chat, attribute).toMatch(new RegExp(`@attr \\{[^}]+\\} ${attribute} `));
    });

    it('says nothing of what is left as it comes', () => {
        for (const framework of FRAMEWORKS) {
            const written = files(framework, DEFAULTS, '');
            expect(written.some(({ name }) => name === 'chat.css')).toBe(false);
            expect(written.map(({ code }) => code).join('\n')).not.toMatch(/setBubbleActions|setTurnSummary|setAvatarProvider|composer|skins/);
        }
    });

    it('comes back from its address, and takes nothing else from one', () => {
        expect(fromQuery(toQuery(EVERYTHING), ['neon'])).toEqual(EVERYTHING);
        expect(fromQuery('skin=../x&light=ground-red;}.evil-112233.constructor-112233&font=comic&composer=diagonal&kit=evil&copy=yes', ['neon'])).toEqual(DEFAULTS);
    });
});

describe('the colours of a composed chat', () => {
    it('are written for their own light alone', () => {
        const both = { ...DEFAULTS, light: { ground: '#fff7ed' }, dark: { ground: '#101820' } };
        const said = colourSheet({ ...both, theme: 'dark' });
        expect(said).toMatch(/\[data-aparte-theme="light"\],[^{]+\{\n {2}--aparte-bg: #fff7ed;/);
        expect(said).toMatch(/\[data-aparte-theme="dark"\],[^{]+\{\n {2}--aparte-bg: #101820;/);
        expect(colourSheet({ ...both, theme: 'system' }).match(/@media \(prefers-color-scheme: (light|dark)\)/g)).toHaveLength(2);
        expect(colourSheet({ ...both, kit: 'shadcn' }), 'an app with its own components has its own colours').toBe('');
    });

    // Yellow, white and black are where a palette made from one colour goes wrong.
    it.each(['#7a4d08', '#1d4ed8', '#facc15', '#ffffff', '#000000', '#22c55e', '#e11d48', '#a3a3a3'])('made from %s, every text is read on every ground', (accent) => {
        for (const dark of [false, true]) {
            const p = matching(accent, dark);
            for (const value of Object.values(p)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
            for (const ink of [p.text, p.quiet]) for (const ground of [p.ground, p.raised, p.hollow]) expect(contrast(ink, ground), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
            expect(contrast(p.accent, p.ground)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(p.onAccent, p.accent)).toBeGreaterThanOrEqual(4.5);
            expect(inkOn(p.accent)).toBe(p.onAccent);
        }
    });
});
