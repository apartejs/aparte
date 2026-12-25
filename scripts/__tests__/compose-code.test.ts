/**
 * The code `/compose/` prints is code somebody pastes: it parses in its own language, and every name in it is one of ours.
 * What it draws is seen in a browser (e2e/tests-site/compose.spec.ts).
 */
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FRAMEWORKS, SPEAKS, files, type Framework, type Kits } from '../../apps/docs/src/compose/code';
import { DEFAULTS, fromQuery, toQuery, variables, type Settings } from '../../apps/docs/src/compose/settings';

const EVERYTHING: Settings = {
    kit: 'aparte', skin: 'neon', theme: 'dark', accent: '#1d4ed8', corners: 'round', spacing: 'airy', text: 'large', composer: 'stacked', attach: true,
    placeholder: 'Say "hi" to {me} & <you>', side: 'start', name: false, avatar: true, copy: true, retry: true, edit: true, feedback: true, fold: true, centre: true, welcome: 'A "welcome" for {you} & <me>',
};
const KITS: Kits = { tag: '@next', install: { React: 'add react', Vue: 'add vue', Svelte: 'add svelte', Angular: 'npm install @aparte/kit-material@next' } };
const CASES: Settings[] = [DEFAULTS, EVERYTHING, { ...EVERYTHING, kit: 'shadcn' }, { ...EVERYTHING, kit: 'material' }, { ...DEFAULTS, welcome: '', centre: false }];
const all = CASES.flatMap((settings) => SPEAKS[settings.kit].map((framework) => [`${framework}, ${toQuery(settings).slice(0, 40) || 'as it comes'}`, framework, settings] as const));
const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
/** What an engine would run: the scripts of a file, whatever it is written in. */
const scripts = (name: string, code: string): string[] => (/\.(tsx?|js)$/.test(name) ? [code] : [...code.matchAll(/<script[^>]*>\n([^]*?)<\/script>/g)].map((m) => m[1]!));

describe('the code of a composed chat', () => {
    it.each(all)('%s: parses', (_name, framework, settings) => {
        for (const { name, code } of files(framework as Framework, settings, KITS)) {
            for (const script of scripts(name, code)) {
                const { diagnostics } = ts.transpileModule(script, { fileName: name.endsWith('x') ? 'a.tsx' : 'a.ts', reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve, experimentalDecorators: true } });
                expect((diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')), `${name}\n${script}`).toEqual([]);
            }
        }
    });

    it('uses names of the library alone', () => {
        const config = readdirSync(new URL('../../packages/core/src/config/', import.meta.url)).filter((file) => file.endsWith('.ts')).map((file) => read(`packages/core/src/config/${file}`)).join('\n'), sheets = read('packages/core/src/styles/theme.css'), chat = read('packages/core/src/components/chat/aparte-chat.ts');
        const text = all.flatMap(([, framework, settings]) => files(framework as Framework, settings, KITS)).map(({ code }) => code).join('\n');
        const methods = new Set([...text.matchAll(/aparteGlobalConfig\.(\w+)\(/g)].map((m) => m[1]!));
        expect(methods.size).toBeGreaterThan(4);
        for (const method of methods) expect(config, method).toMatch(new RegExp(`^    ${method}\\(`, 'm'));
        for (const name of Object.keys(variables(EVERYTHING))) expect(sheets, name).toContain(`${name}:`);
        for (const attribute of ['composer-layout', 'center-empty', 'attachments', 'placeholder']) expect(chat, attribute).toMatch(new RegExp(`@attr \\{[^}]+\\} ${attribute} `));
    });

    it('says nothing of what is left as it comes', () => {
        for (const framework of FRAMEWORKS) {
            const written = files(framework, DEFAULTS, KITS);
            expect(written.some(({ name }) => name === 'chat.css')).toBe(false);
            expect(written.map(({ code }) => code).join('\n')).not.toMatch(/setBubbleActions|setTurnSummary|setAvatarProvider|composer|skins/);
        }
    });

    it('installs a kit by its own command, and takes it from where that command puts it', () => {
        const kit = (framework: Framework, one: Settings['kit']): string => files(framework, { ...DEFAULTS, kit: one }, KITS).map(({ code }) => code).join('\n');
        for (const framework of SPEAKS.shadcn) {
            const code = kit(framework, 'shadcn');
            expect(code.split('\n').slice(0, 2)).toEqual([KITS.install[framework], 'npm install @aparte/provider-scenario@next']);
            // The place each command writes to is said by the registry's own items (gen-kit-registry.test.ts).
            expect(code).toContain(framework === 'Svelte' ? "import { aparteKit } from '#lib/components/aparte-kit/index.js';" : "import { aparteKit } from '@/components/aparte-kit';");
            expect(code).not.toContain('@aparte/kit');
        }
        expect(kit('Angular', 'material')).toMatch(/import \{ materialKit \} from '@aparte\/kit-material';[^]*@import '@aparte\/core\/styles\.css';\n@import '@aparte\/kit-material\/styles\.css';/);
        expect(files('React', DEFAULTS, KITS)[0]!.code).toBe('npm install @aparte/core@next @aparte/react@next @aparte/kit@next @aparte/provider-scenario@next');
    });

    it('says light and dark the way the kit hears it', () => {
        const page = (framework: Framework, one: Settings['kit'], theme: Settings['theme']): string | undefined => files(framework, { ...DEFAULTS, kit: one, theme }, KITS).find(({ name }) => name === 'index.html')?.code;
        // shadcn's own class, which the kit's stylesheet reads; an app of shadcn is light without it.
        expect(page('Vue', 'shadcn', 'dark')).toBe('<html class="dark">');
        expect(page('Vue', 'shadcn', 'light')).toBeUndefined();
        // Material's theme says `color-scheme: light` on the body, and that is where it is changed.
        expect(page('Angular', 'material', 'dark')).toBe('<body style="color-scheme: dark">');
        expect(page('Angular', 'material', 'system')).toBe('<body style="color-scheme: light dark">');
        expect(page('React', 'aparte', 'dark')).toBe('<html data-aparte-theme="dark">');
    });

    it('comes back from its address, and takes nothing else from one', () => {
        expect(fromQuery(toQuery(EVERYTHING), ['neon'])).toEqual(EVERYTHING);
        expect(fromQuery('skin=../x&accent=red;}&composer=diagonal&kit=evil&copy=yes', ['neon'])).toEqual(DEFAULTS);
    });
});
