/**
 * The code `/compose/` prints is code somebody pastes: it parses in its own language, and every name in it is one of ours.
 * What it draws is seen in a browser (e2e/tests-site/compose.spec.ts).
 */
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FRAMEWORKS, SPEAKS, files, type Framework, type Kits } from '../../apps/docs/src/compose/code';
import { contrast, inkOn, matching } from '../../apps/docs/src/compose/colour';
import { KIT_IDS, KIT_PICKS, kitOf, SHELF } from '../../apps/docs/src/compose/kits';
import { shades } from '../../apps/docs/src/compose/palettes';
import { colours, colourSheet, COLOURS, DEFAULTS, fromQuery, isOn, STARTS, toQuery, variables, type Settings } from '../../apps/docs/src/compose/settings';
import { PALETTES } from '../../apps/docs/src/home/looks';

const EVERYTHING: Settings = {
    kit: 'aparte', skin: 'neon', palette: 'nord', theme: 'dark', light: { ground: '#fff7ed' }, dark: { accent: '#1d4ed8', raised: '#101820', question: '#22303c' }, font: 'mono', corners: 'round', spacing: 'airy', text: 'large', composer: 'stacked', messages: 'log', terminal: true, attach: true,
    placeholder: 'Say "hi" to {me} & <you>', side: 'start', name: false, avatar: true, copy: true, retry: true, edit: true, feedback: true, fold: true, centre: true, welcome: 'A "welcome" for {you} & <me>',
};
const KITS: Kits = { tag: '@next', examples: 'https://example.test/examples', install: { React: 'add react', Vue: 'add vue', Svelte: 'add svelte', Angular: 'npm install @aparte/kit-material@next' } };
const CASES: Settings[] = [DEFAULTS, ...KIT_IDS.map((kit) => ({ ...EVERYTHING, kit })), { ...DEFAULTS, welcome: '', centre: false }, { ...DEFAULTS, ...STARTS.chat.sets }, { ...DEFAULTS, ...STARTS.agent.sets }, { ...DEFAULTS, ...STARTS.agent.sets, welcome: '' }];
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

    it.each(KIT_IDS.filter((id) => kitOf(id)?.copy))('%s: gives the file it imports, and where to copy it from', (id) => {
        const kit = kitOf(id)!, from = `apps/examples/${kit.copy!.from}/`;
        const source = readdirSync(new URL(`../../${from}`, import.meta.url)).filter((file) => /\.(tsx?|vue)$/.test(file)).map((file) => read(`${from}${file}`)).join('\n');
        expect(source).toMatch(new RegExp(`export const ${kit.exports}\\b`));
        // What it imports besides the app's own library, its framework and aparté: said where it is installed.
        const packages = new Set([...source.matchAll(/from '((?:@[\w-]+\/)?[\w-]+)/g)].map((m) => m[1]!));
        const own = [/^@aparte\//, /^(react|react-dom|vue)$/, /^@?(antd|vuetify)$/, /^@mui\/material$/, /^@emotion\/react$/, /^@mantine\/core$/];
        expect([...packages].filter((name) => !own.some((one) => one.test(name))).sort()).toEqual([...(kit.needs ?? [])].sort());
        if (kit.also) {
            const [, name, file] = /import \{ (\w+) \} from '\.\/([\w-]+)'/.exec(kit.also.import)!;
            expect(read(`${from}${file}.ts`)).toMatch(new RegExp(`export const ${name}\\b`));
        }
        for (const framework of SPEAKS[id]) {
            const written = files(framework, { ...DEFAULTS, kit: id }, KITS).map(({ code }) => code).join('\n');
            expect(written, framework).toContain(`import { ${kit.exports} } from './aparte-kit'`);
            expect(written, framework).toContain(`setKit(${kit.exports})`);
            expect(written, framework).toContain(`${KITS.examples}/${kit.copy!.from}`);
            // The chat and the package of the framework: nothing else brings them.
            const wrapper = framework === 'Vanilla' ? '' : ` @aparte/${framework.toLowerCase()}@next`;
            expect(written.split('\n')[0], framework).toBe(['npm install @aparte/core@next', wrapper, ' @aparte/provider-scenario@next', ...(kit.needs ?? []).map((name) => ` ${name}`)].join(''));
        }
    });

    it('offers each framework the kits made for it, once and ours first, and each is installed or copied', () => {
        for (const framework of FRAMEWORKS) {
            const offered = KIT_PICKS.filter(({ speaks }) => speaks.includes(framework)).map(({ id }) => id);
            expect(offered[0], framework).toBe('aparte');
            expect([...offered].sort(), framework).toEqual(KIT_IDS.filter((id) => SPEAKS[id].includes(framework)).sort());
        }
        expect(SHELF.map(({ id }) => id).sort(), 'and the home shows them all').toEqual([...KIT_IDS].sort());
        for (const id of KIT_IDS.filter((one) => one !== 'aparte')) expect([kitOf(id)!.installed, kitOf(id)!.copy].filter(Boolean), id).toHaveLength(1);
        for (const id of KIT_IDS) for (const framework of Object.keys(kitOf(id)?.installed ?? {})) expect(SPEAKS[id], id).toContain(framework);
        expect(FRAMEWORKS[0]).toBe('Vanilla');
    });

    it('has a picture of every kit for the board of guides/kits, by day and by night, and light to fetch', () => {
        const folder = new URL('../../apps/docs/public/kits/', import.meta.url), pictures = readdirSync(folder);
        expect(pictures.sort()).toEqual(KIT_IDS.filter((id) => id !== 'aparte').flatMap((id) => [`${id}-dark.webp`, `${id}-light.webp`]).sort());
        expect(pictures.reduce((sum, name) => sum + readFileSync(new URL(name, folder)).length, 0)).toBeLessThan(250_000);
    });

    it('uses names of the library alone', () => {
        const config = readdirSync(new URL('../../packages/core/src/config/', import.meta.url)).filter((file) => file.endsWith('.ts')).map((file) => read(`packages/core/src/config/${file}`)).join('\n'), sheets = read('packages/core/src/styles/theme.css') + read('packages/plugins/kit/src/styles/skins/pebble.css'), chat = read('packages/core/src/components/chat/aparte-chat.ts');
        const text = all.flatMap(([, framework, settings]) => files(framework as Framework, settings, KITS)).map(({ code }) => code).join('\n');
        const methods = new Set([...text.matchAll(/aparteGlobalConfig\.(\w+)\(/g)].map((m) => m[1]!));
        expect(methods.size).toBeGreaterThan(4);
        for (const method of methods) expect(config, method).toMatch(new RegExp(`^    ${method}\\(`, 'm'));
        for (const name of [...Object.keys(variables(EVERYTHING)), ...Object.values(COLOURS).map(({ to }) => to)]) expect(sheets, name).toContain(name);
        for (const attribute of ['composer-layout', 'message-layout', 'center-empty', 'attachments', 'placeholder']) expect(chat, attribute).toMatch(new RegExp(`@attr \\{[^}]+\\} ${attribute} `));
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
        expect(fromQuery(toQuery(EVERYTHING), ['neon'], ['nord'])).toEqual(EVERYTHING);
        expect(fromQuery('skin=../x&palette=../y&light=ground-red;}.evil-112233.constructor-112233&font=comic&composer=diagonal&kit=evil&copy=yes', ['neon'])).toEqual(DEFAULTS);
    });

    it('an agent has its log and its commands beside, in every framework', () => {
        const agent = { ...DEFAULTS, ...STARTS.agent.sets };
        for (const framework of FRAMEWORKS) {
            const text = files(framework, agent, KITS).map(({ code }) => code).join('\n');
            expect(text, framework).toMatch(/(messageLayout|message-layout)="log"/);
            expect(text, framework).toContain("setupTerminal({ tool: 'run_command' });");
            expect(text, framework).toMatch(/npm install .*@aparte\/plugin-terminal/);
            expect(text, framework).toMatch(/<(aparte-split|AparteSplit)[\s\S]*id="chat"[\s\S]*for="chat"/);
            // The root defines the chat alone: a component brings the split with it, a tag written by hand does not.
            expect(text, framework).toMatch({ React: /AparteSplit,[^}]*} from '@aparte\/react'/, Angular: /imports: \[AparteChatComponent, AparteSplitDirective\]/ }[framework as string] ?? /from '@aparte\/core\/all'/);
        }
    });

    it('a start is on while everything it sets is as it set it', () => {
        const agent = { ...DEFAULTS, ...STARTS.agent.sets };
        expect([isOn('agent', agent), isOn('chat', agent), isOn('agent', { ...agent, skin: 'neon' }), isOn('agent', { ...agent, messages: 'reply' })]).toEqual([true, false, true, false]);
        expect([isOn('chat', DEFAULTS), isOn('agent', DEFAULTS)], 'nothing is chosen for who has just come').toEqual([false, false]);
    });
});

describe('the colours of a composed chat', () => {
    it('every palette of the kit is offered, with four of its colours for each light', () => {
        const files = readdirSync(new URL('../../packages/plugins/kit/src/styles/palettes/', import.meta.url)).map((file) => file.replace('.css', '')).sort();
        expect(PALETTES.map(({ id }) => id).sort()).toEqual(files);
        for (const id of files) {
            const { light, dark } = shades(read(`packages/plugins/kit/src/styles/palettes/${id}.css`));
            expect([light.length, dark.length], id).toEqual([4, 4]);
            expect(contrast(light[0]!, dark[0]!), `${id}: day and night are two`).toBeGreaterThan(4);
        }
    });

    it('are written for their own light alone', () => {
        const both = { ...DEFAULTS, light: { ground: '#fff7ed' }, dark: { ground: '#101820' } };
        const said = colourSheet({ ...both, theme: 'dark' });
        expect(said).toMatch(/\[data-aparte-theme="light"\],[^{]+\{\n {2}--aparte-bg: #fff7ed;/);
        expect(said).toMatch(/\[data-aparte-theme="dark"\],[^{]+\{\n {2}--aparte-bg: #101820;/);
        expect(colourSheet({ ...both, theme: 'system' }).match(/@media \(prefers-color-scheme: (light|dark)\)/g)).toHaveLength(2);
        expect(colourSheet({ ...both, kit: 'shadcn' }), 'an app with its own components has its own colours').toBe('');
    });

    it('a ground of the other light tells the look, so its reliefs and its inks follow', () => {
        const by = (light: 'light' | 'dark', ground: string): string | undefined => colours({ ...DEFAULTS, [light]: { ground } }, light)['--aparte-ink-l'];
        expect([by('light', '#101820'), by('dark', '#fff7ed')]).toEqual(['0.85', '0.4']);
        expect([by('light', '#fff7ed'), by('dark', '#101820')], 'nothing to say in its own light').toEqual([undefined, undefined]);
    });

    it('quieter text is the ink of a button with no fill, where the look does not say so itself', () => {
        const neutral = (skin: string): string | undefined => colours({ ...DEFAULTS, skin, light: { quiet: '#4a5568' } }, 'light')['--aparte-neutral'];
        expect([neutral(''), neutral('neon')]).toEqual(['#4a5568', undefined]);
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
