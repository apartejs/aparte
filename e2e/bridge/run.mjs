/**
 * The bridge to 2.0, proved: a page written with the lines of 2.0 is built as it is with the packages of
 * the last 1.x, then with those of 2.0. In both it works and says nothing on the console, and with the
 * skin `classic` it is drawn the same, but for what ALLOWED lists.
 *
 *     node e2e/bridge/run.mjs [--one <where>] [--two <where>] [--shots <folder>]
 *
 * <where> is `here` (this checkout, built and packed: the default for --one), a folder that holds the
 * packages' `.tgz` files, or a version or a tag of npm (the default for --two is `next`, once a
 * pre-release of 2.0 is there). By hand, and before each pre-release. No window opens.
 *
 * What it does not see: Vue, Svelte and Angular, a server, and bundlers other than esbuild
 * (`scripts/__tests__/a-line-of-2-0-alone.test.ts` has Vite). A part is compared by its own box and its own
 * style: look at the pictures of `--shots` for the rest.
 */
/* global document, window, getComputedStyle */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const esbuild = createRequire(join(root, 'packages/core/package.json'))('esbuild');
const ts = createRequire(join(root, 'package.json'))('typescript');
const { values: options } = parseArgs({ options: { one: { type: 'string', default: 'here' }, two: { type: 'string', default: 'next' }, shots: { type: 'string' } } });

const PACKAGES = { core: 'packages/core', engine: 'packages/engine', kit: 'packages/plugins/kit', react: 'packages/wrappers/react' };
const PAGES = ['app.js', 'app-react.js', 'app-root.js'];

/** What a page is read by: a name, where it is, and what is compared there. */
const INK = ['color', 'background-color'], EDGE = ['border-top-width', 'border-top-color', 'border-top-left-radius'], WORDS = ['font-size', 'font-weight', 'font-family'], ROOM = ['padding-left', 'padding-top'], SIZE = ['height'];
/** Where it stands and how wide it is, to the pixel: read from its box. */
const PLACE = ['x', 'width'];
const PARTS = {
    'the ground of the chat': ['.aparte-app-shell aparte-chat', INK],
    'a button of the app, solid': ['#mine .aparte-btn--solid', [...INK, ...EDGE, ...WORDS, ...ROOM, ...SIZE]],
    'a button of the app, outline': ['#mine .aparte-btn--outline', [...INK, ...EDGE, ...WORDS, ...ROOM, ...SIZE]],
    'a field of the app': ['#mine .aparte-field', [...INK, ...EDGE, ...WORDS, ...ROOM, ...SIZE]],
    'a tag': ['#mine .aparte-tag', [...INK, ...EDGE, ...WORDS]],
    'an alert': ['#mine .aparte-alert', [...INK, ...WORDS]],
    'a card': ['#mine .aparte-card', [...INK, ...EDGE]],
    'a list': ['#mine .aparte-select-trigger', [...INK, ...EDGE, ...WORDS, ...SIZE]],
    'a spinner': ['#mine aparte-progress-spinner', ['color', 'width', 'height']],
    'an icon': ['#mine aparte-icon', ['width', 'height']],
    'the sidebar': ['aparte-sidebar', [...INK, ...PLACE]],
    'a conversation': ['.aparte-conv-item:not(.aparte-conv-item--active)', [...WORDS, 'color']],
    'the open conversation': ['.aparte-conv-item--active', [...INK, ...WORDS]],
    'the title of the header': ['.aparte-app-header__title', [...WORDS, 'color']],
    'the bubble of the person': ['.aparte-message[data-role="user"] .aparte-message-content', [...INK, ...EDGE, ...PLACE]],
    'what the person said': ['.aparte-message[data-role="user"] .aparte-message-content :is(.aparte-content, .aparte-segments)', ['color', ...WORDS]],
    'the reply': ['.aparte-message[data-role="assistant"] .aparte-message-content :is(.aparte-content, .aparte-segments)', ['color', ...WORDS, 'x']],
    'the message box': ['.aparte-app-shell .aparte-composer-shell', [...INK, ...EDGE, ...PLACE]],
    'the field': ['.aparte-app-shell aparte-composer-input [contenteditable]', ['color', ...WORDS]],
};
/** As the page prints it. */
const TESTS_CONFIG = `import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'jsdom', alias: [
    { find: /^@aparte\\/core(\\/all)?$/, replacement: '@aparte/core/browser' },
    { find: /^@aparte\\/kit$/, replacement: '@aparte/kit/browser' },
] } });
`;
const FONT = 'the list, the header and the field are written in --aparte-font-family, as the messages were: the font of the page no longer reaches them';
/** What 2.0 draws otherwise even under `classic`: a part, its properties, and why. Nothing else may differ, and what no longer does leaves the list. */
const ALLOWED = {
    'a button of the app, solid': [['border-top-color', 'font-weight'], 'the edge is transparent over the same ground; the words are a step heavier'],
    'a button of the app, outline': [['font-weight'], 'the words are a step heavier'],
    'a tag': [['border-top-color'], 'the edge is transparent over the same ground'],
    'an alert': [['background-color'], 'a lighter tint, and a dot that says its tone'],
    'a list': [['color', 'height'], 'its ink is the theme\'s, not the browser\'s; one pixel less'],
    'a conversation': [['font-family'], FONT],
    'the open conversation': [['font-family'], FONT],
    'the title of the header': [['font-family'], FONT],
    'the field': [['font-family'], FONT],
};

// One string and a shell: npm and pnpm are scripts on Windows.
const run = (cwd, command, args) => execSync([command, ...args].join(' '), { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
const work = mkdtempSync(join(tmpdir(), 'aparte-bridge-'));

/** The folder of a side: its packages installed as an app installs them. */
function install(name, where) {
    const to = join(work, name);
    mkdirSync(to);
    let wanted;
    if (where === 'here' || existsSync(where)) {
        const from = where === 'here' ? join(to, 'packed') : resolve(where);
        if (where === 'here') {
            mkdirSync(from);
            for (const dir of Object.values(PACKAGES)) run(join(root, dir), 'pnpm', ['pack', '--pack-destination', `"${from}"`]);
        }
        const files = readdirSync(from, { recursive: true }).map(String).filter((file) => file.endsWith('.tgz'));
        wanted = Object.keys(PACKAGES).map((pkg) => {
            const file = files.find((one) => new RegExp(`(^|[\\\\/])aparte-${pkg}-\\d[^\\\\/]*\\.tgz$`).test(one));
            if (!file) throw new Error(`no package of @aparte/${pkg} in ${from}`);
            return `"${join(from, file)}"`;
        });
    } else wanted = Object.keys(PACKAGES).map((pkg) => `@aparte/${pkg}@${where}`);
    writeFileSync(join(to, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    run(to, 'npm', ['install', '--no-audit', '--no-fund', '--prefer-offline', ...wanted, 'react@19', 'react-dom@19', '@types/react@19', 'vitest@2', 'jsdom@25']);
    return { name: `${name} (${JSON.parse(readFileSync(join(to, 'node_modules/@aparte/core/package.json'), 'utf8')).version})`, to };
}

async function build({ to }, page) {
    const { outputFiles } = await esbuild.build({
        stdin: { contents: readFileSync(join(here, page), 'utf8'), resolveDir: to, sourcefile: page },
        bundle: true, format: 'esm', write: false, outdir: to, target: 'es2022', logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' },
    });
    const file = (end) => outputFiles.find(({ path }) => path.endsWith(end)).text;
    return { js: file('.js'), css: file('.css') };
}

const browser = await chromium.launch();
async function open(built, dark, shot) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    const said = [];
    page.on('pageerror', (error) => said.push(`error: ${error.message}`));
    page.on('console', (message) => { if (['warning', 'error'].includes(message.type())) said.push(message.text().slice(0, 300)); });
    await page.route('**/*', (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>The bridge</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/app.css"><body><script type="module" src="/app.js"></script>' });
        return route.fulfill(pathname === '/app.js' ? { contentType: 'text/javascript', body: built.js } : { contentType: 'text/css', body: built.css });
    });
    await page.goto('http://bridge.test/');
    await page.waitForFunction(() => window.bridge);
    // What the console has to say of a tag nothing defines comes two seconds after the chat.
    await page.waitForTimeout(2600);
    if (shot) await page.screenshot({ path: shot, fullPage: true });
    const read = await page.evaluate((parts) => ({
        bridge: window.bridge,
        undefined: [...new Set([...document.querySelectorAll(':not(:defined)')].map((el) => el.localName))],
        parts: Object.fromEntries(Object.entries(parts).map(([name, [selector, properties]]) => {
            const el = document.querySelector(selector), css = el && getComputedStyle(el), box = el?.getBoundingClientRect();
            return [name, css && Object.fromEntries(properties.map((property) => [property, property === 'x' || property === 'width' ? `${Math.round(box[property])}px` : css.getPropertyValue(property)]))];
        })),
    }), PARTS);
    return { page, said, ...read };
}

let failed = 0;
const check = (ok, what, more = '') => { if (!ok) failed += 1; console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}${ok || !more ? '' : `\n     ${more}`}`); };

try {
    const sides = [install('one', options.one), install('two', options.two)];
    if (options.shots) mkdirSync(options.shots, { recursive: true });
    const drawn = {};
    for (const side of sides) for (const file of PAGES) {
        const built = await build(side, file);
        for (const dark of file === 'app.js' ? [false, true] : [false]) {
            const label = `${side.name}, ${file}${dark ? ', dark' : ''}`;
            const seen = await open(built, dark, options.shots && join(options.shots, `${side.name.split(' ')[0]}-${file.replace('.js', '')}${dark ? '-dark' : ''}.png`));
            if (file === 'app-root.js') {
                // The one page that forgets a line: nothing to say in 1.x, the line to write in 2.0.
                if (side === sides[0]) check(seen.said.length === 0 && seen.undefined.length === 0, `${label}: the root still defines everything`, [...seen.said, ...seen.undefined].join(' | '));
                else check(seen.said.length === 1 && seen.said[0].includes('@aparte/core/all'), `${label}: the console names the tag and the line to write`, seen.said.join(' | ') || 'nothing said');
            } else {
                check(seen.undefined.length === 0, `${label}: every tag is defined`, seen.undefined.join(', '));
                check(seen.said.length === 0, `${label}: nothing on the console`, seen.said.join(' | '));
            }
            if (file === 'app.js') {
                check(seen.bridge.isSelect && seen.bridge.select === 'aparte-select' && seen.bridge.undo === 'function', `${label}: the names of the kit work`, JSON.stringify(seen.bridge));
                drawn[`${side === sides[0] ? 'one' : 'two'}${dark}`] = seen.parts;
            }
            if (file === 'app-react.js') {
                await seen.page.locator('aparte-select [role="combobox"]').click();
                await seen.page.getByRole('option', { name: 'A' }).click();
                check((await seen.page.evaluate(() => window.bridge.chosen)).join() === 'a', `${label}: a choice in the list reaches the app`);
                check(await seen.page.getByText('Hello').count() > 0 && await seen.page.getByText('One conversation').count() > 0, `${label}: the chat and the list are drawn`);
            }
            await seen.page.close();
        }
    }
    for (const side of sides) {
        for (const file of ['app.test.js', 'app-types.tsx']) copyFileSync(join(here, file), join(side.to, file));
        writeFileSync(join(side.to, 'vitest.config.js'), TESTS_CONFIG);
        let said = '';
        try { run(side.to, 'npx', ['vitest', 'run', '--pool=threads', '--poolOptions.threads.singleThread']); } catch (error) { said = `${error.stdout}${error.stderr}`.slice(-600); }
        check(said === '', `${side.name}: the tests of an app, with the aliases of the page`, said);
        const program = ts.createProgram([join(side.to, 'app-types.tsx')], { strict: true, noEmit: true, skipLibCheck: true, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, types: [] });
        const wrong = ts.getPreEmitDiagnostics(program).map((one) => ts.flattenDiagnosticMessageText(one.messageText, ' ').slice(0, 200));
        check(wrong.length === 0, `${side.name}: the types of the lines, in React`, wrong.join(' | '));
    }
    for (const dark of [false, true]) for (const name of Object.keys(PARTS)) {
        const [one, two] = [drawn[`one${dark}`][name], drawn[`two${dark}`][name]], where = `${name}, ${dark ? 'dark' : 'light'}`;
        if (!one || !two) { check(false, `${where}: found in both`, `${one ? 'two' : 'one'} has none`); continue; }
        const moved = Object.keys(one).filter((property) => one[property] !== two[property]);
        const [allowed, why] = ALLOWED[name] ?? [[], ''];
        const wrong = moved.filter((property) => !allowed.includes(property)), over = allowed.filter((property) => !moved.includes(property));
        check(wrong.length === 0, `${where}: drawn the same${allowed.length ? `, but for its ${allowed.join(' and its ')} (${why})` : ''}`, wrong.map((property) => `${property}: ${one[property]} → ${two[property]}`).join('; '));
        if (over.length > 0) check(false, `${where}: ${over.join(', ')} no longer differs`, 'take it out of ALLOWED');
    }
} finally {
    await browser.close();
    rmSync(work, { recursive: true, force: true });
}
console.log(failed === 0 ? '\nThe bridge holds.' : `\n${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
