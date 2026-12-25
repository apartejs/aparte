/**
 * Any skin in any colour: a palette of `@aparte/kit`, `data-aparte-palette`, over a skin or over the look a chat comes
 * with. It wins over the skin and loses to the app, it is read in both lights, and it leaves nothing of the skin's
 * first colours.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { AXE, unread } from '../helpers/unread';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

const at = (path: string): string => fileURLToPath(new URL(`../../packages/plugins/kit/${path}`, import.meta.url));
const names = (folder: string): string[] => readdirSync(at(`src/styles/${folder}`)).map((file) => file.replace('.css', ''));
const PALETTES = names('palettes');
const SKINS = names('skins');
const LIGHTS = ['light', 'dark'] as const;
/** Three skins that have nothing in common, and three palettes. */
const PAIRS = [['neon', 'nord'], ['retro-95', 'dracula'], ['pebble', 'gruvbox']] as const;

let js = '', whole = '';
const sheet = (folder: string, name: string): string => (name ? readFileSync(at(`dist/${folder}/${name}.css`), 'utf8') : '');
test.beforeAll(async () => {
    js = await coreInPage();
    whole = readFileSync(at('dist/index.css'), 'utf8');
});
test.use({ trace: 'off', viewport: { width: 1000, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

const wear = (page: Page, given: Record<string, string | null>): Promise<void> => page.evaluate((attributes) => {
    for (const [name, value] of Object.entries(attributes)) if (value === null) document.documentElement.removeAttribute(name); else document.documentElement.setAttribute(name, value);
}, given);

test.describe('its place', () => {
    /** The ground of the chat, and the colour of its buttons. */
    const read = (page: Page): Promise<string> => page.evaluate(() => {
        const style = getComputedStyle(document.querySelector('aparte-chat')!);
        return ['--aparte-bg', '--aparte-primary'].map((name) => style.getPropertyValue(name)).join(' ');
    });
    const source = readFileSync(at('src/styles/palettes/nord.css'), 'utf8');
    const [light, dark] = ['bg', 'primary'].map((name) => [...source.matchAll(new RegExp(`--aparte-${name}: (#\\w+);`, 'g'))].map((m) => m[1]!)).reduce((bg, primary) => bg.map((one, i) => `${one} ${primary[i]}`)) as [string, string];
    const NORD = { light, dark };
    const show = (page: Page, [html, box, chat]: readonly [string, string, string], order: 'after' | 'before', app = ''): Promise<void> => {
        const sheets = [sheet('skins', 'pebble'), sheet('palettes', 'nord')];
        return page.setContent(`<!doctype html><html ${html}><style>${app}</style>${[whole, ...(order === 'after' ? sheets : sheets.reverse())].map((css) => `<style>${css}</style>`).join('')}<body><div ${box}><aparte-chat ${chat}></aparte-chat></div></body></html>`);
    };
    const SKIN = 'data-aparte-skin="pebble"', PALETTE = 'data-aparte-palette="nord"', DARK = 'data-aparte-theme="dark"', LIGHT = 'data-aparte-theme="light"';

    for (const machine of LIGHTS) {
        test(`wins over the skin wherever each is worn, on a ${machine} machine, whichever sheet is last`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: machine });
            const places: [readonly [string, string, string], 'light' | 'dark'][] = [
                [[PALETTE, '', ''], machine], [['', PALETTE, ''], machine], [['', '', PALETTE], machine],
                [[`${SKIN} ${PALETTE}`, '', ''], machine], [[SKIN, PALETTE, ''], machine], [[PALETTE, SKIN, ''], machine], [[PALETTE, '', SKIN], machine], [['', '', `${SKIN} ${PALETTE}`], machine],
                [[`${SKIN} ${PALETTE} ${DARK}`, '', ''], 'dark'], [[`${PALETTE} ${LIGHT}`, '', SKIN], 'light'], [[`${PALETTE} ${DARK}`, '', SKIN], 'dark'],
                [[DARK, PALETTE, SKIN], 'dark'], [[DARK, LIGHT, PALETTE], 'light'], [[LIGHT, DARK, `${SKIN} ${PALETTE}`], 'dark'], [[LIGHT, `${SKIN} ${PALETTE}`, ''], 'light'], [[PALETTE, DARK, ''], 'dark'], [[`${PALETTE} ${DARK}`, SKIN, LIGHT], 'light'],
            ];
            for (const [where, light] of places) {
                for (const order of ['after', 'before'] as const) {
                    await show(page, where, order);
                    expect(await read(page), `${where.join(' > ')}, ${order}`).toBe(NORD[light]);
                }
            }
        });
    }

    test("a value of the app's wins over it: on the root, and by a class on the chat", async ({ page }) => {
        for (const where of [[`${SKIN} ${PALETTE} ${LIGHT}`, '', ''], [`${PALETTE} ${LIGHT}`, '', '']] as const) {
            await show(page, where, 'after', ':root { --aparte-primary: rgb(1, 2, 3); }');
            expect(await read(page)).toBe(`${light.split(' ')[0]} rgb(1, 2, 3)`);
        }
        await show(page, ['', '', `class="mine" ${SKIN} ${PALETTE} ${LIGHT}`], 'after', '.mine { --aparte-primary: rgb(1, 2, 3); }');
        expect(await read(page)).toBe(`${light.split(' ')[0]} rgb(1, 2, 3)`);
    });

    test('works out again what core works out, on a box that wears it', async ({ page }) => {
        await show(page, [LIGHT, PALETTE, ''], 'after');
        const [inBox, onPage] = await page.evaluate(() => ['div', 'html'].map((where) => getComputedStyle(document.querySelector(where)!).getPropertyValue('--aparte-surface-3')));
        expect(inBox).not.toBe(onPage);
    });
});

for (const palette of PALETTES) {
    for (const light of LIGHTS) {
        test(`${palette}, ${light}: text, the two colours and code are read on the three grounds`, async ({ page }) => {
            await page.setContent(`<!doctype html><html data-aparte-palette="${palette}" data-aparte-theme="${light}"><style>${whole}${sheet('palettes', palette)}</style><body><aparte-chat></aparte-chat></body></html>`);
            const read = await page.evaluate(() => {
                const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
                const chat = document.querySelector('aparte-chat')!;
                const bright = (name: string): number => {
                    const probe = chat.appendChild(document.createElement('i'));
                    probe.style.color = `var(--aparte-${name}, #7f7f7f)`;
                    for (const layer of ['#fff', getComputedStyle(probe).color]) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
                    probe.remove();
                    const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
                };
                const ratio = (one: string, other: string): number => { const [low, high] = [bright(one), bright(other)].sort((a, b) => a - b); return (high! + 0.05) / (low! + 0.05); };
                const inks = ['text', 'text-muted', 'primary', 'skin-accent', ...['primary', 'secondary', 'neutral', 'info', 'success', 'warning', 'error'].map((one) => `${one}-ink`), ...['keyword', 'string', 'string-expression', 'constant', 'function', 'link', 'comment'].map((one) => `code-token-${one}`)];
                return [
                    ...['bg', 'surface-1', 'surface-2'].flatMap((ground) => inks.map((ink) => [`${ink} on ${ground}`, ratio(ink, ground)] as const)),
                    ['text on surface-3', ratio('text', 'surface-3')] as const, ['text-muted on surface-3', ratio('text-muted', 'surface-3')] as const,
                    ['on-primary on primary', ratio('on-primary', 'primary')] as const, ['on-primary on primary-hover', ratio('on-primary', 'primary-hover')] as const, ['error-text on error-bg', ratio('error-text', 'error-bg')] as const,
                ];
            });
            expect(read.length).toBeGreaterThan(50);
            expect(read.filter(([, ratio]) => ratio < 4.5).map(([what, ratio]) => `${what}: ${ratio.toFixed(2)}`)).toEqual([]);
        });
    }
}

/** Where each colour is painted, by element, part and property; black and white apart, which are nobody's. */
const colours = (page: Page): Promise<string[]> => page.evaluate(() => {
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const memo = new Map<string, string>();
    /** Red, green and blue at full strength, then the strength: drawn faint, a colour is rounded into another. */
    const drawn = (colour: string): string => {
        if (!memo.has(colour)) {
            const [, legacy] = /^rgba\(.*,\s*([\d.]+)\)$/.exec(colour) ?? [], [, modern] = /\/\s*([\d.]+)\)$/.exec(colour) ?? [];
            paint.fillStyle = colour.replace(/^rgba\((.*),[^,]*\)$/, 'rgb($1)').replace(/\s*\/[^)]*\)$/, ')');
            paint.fillRect(0, 0, 1, 1);
            memo.set(colour, [...[...paint.getImageData(0, 0, 1, 1).data].slice(0, 3), Number(legacy ?? modern ?? 1)].join());
        }
        return memo.get(colour)!;
    };
    /** The properties that put a colour on the screen, for this part. */
    const painted = (el: Element, style: CSSStyleDeclaration, part: string): string[] => [
        ...(part || (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'color'].includes(el.type)) || [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim()) || el.querySelector(':scope > svg') ? ['color', 'text-shadow'] : []),
        'background-color', 'background-image', 'box-shadow', 'filter',
        ...['top', 'right', 'bottom', 'left'].filter((side) => style.getPropertyValue(`border-${side}-width`) !== '0px').map((side) => `border-${side}-color`),
        ...(style.outlineStyle === 'none' ? [] : ['outline-color']),
        ...(style.textDecorationLine === 'none' ? [] : ['text-decoration-color']),
    ];
    return [...document.body.querySelectorAll('*:not(svg *)')].flatMap((el, i) => ['', '::before', '::after'].flatMap((part) => {
        const style = getComputedStyle(el, part || undefined);
        if (part && (style.content === 'none' || style.content === 'normal')) return [];
        return painted(el, style, part).flatMap((name) => [...style.getPropertyValue(name).matchAll(/(?:rgba?|color|oklch|oklab)\((?:[^()]|\([^()]*\))*\)/g)]
            .map(([colour]) => drawn(colour))
            .filter((rgba) => { const [r, g, b, a] = rgba.split(',').map(Number); return a! > 0 && !(r === g && g === b && (r === 0 || r === 255)); })
            .map((rgba) => `${i} ${el.localName}.${(el.getAttribute('class') ?? '').split(' ').join('.')}${part} { ${name}: ${rgba} }`));
    }));
});

/** Its first colours, all of them changed? What is painted there with the palette on, and was without it. */
async function left(page: Page, scene: string, css: string, attributes: Record<string, string>, palette: string): Promise<string[]> {
    await drawScene(page, js, css, scene);
    await wear(page, attributes);
    const first = new Set(await colours(page));
    expect(first.size, 'colours were read').toBeGreaterThan(5);
    await wear(page, { 'data-aparte-palette': palette });
    return (await colours(page)).filter((one) => first.has(one));
}

test.describe('nothing stays of the first colours', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'a colour is worked out alike in the three browsers');

    for (const [skin, palette] of PAIRS) {
        for (const light of LIGHTS) {
            test(`${skin} in ${palette}, ${light}`, async ({ page }) => {
                const css = `${whole}${sheet('skins', skin)}${sheet('palettes', palette)}`, attributes = { 'data-aparte-skin': skin, 'data-aparte-theme': light };
                const found: string[] = [];
                for (const scene of ['parts', 'chat', 'approval', 'questions', 'shell', 'row menu', 'prose', 'open list', 'beside the thread']) found.push(...(await left(page, scene, css, attributes, palette)).map((one) => `${scene}: ${one}`));
                expect(found).toEqual([]);
            });
        }
    }

    test('one written by hand in a skin is found', async ({ page }) => {
        const css = `${whole}${sheet('skins', 'neon')}${sheet('palettes', 'nord')}[data-aparte-skin="neon"] .aparte-btn--solid:not(:disabled) { box-shadow: 0 0 4px #ff4a42; }`;
        const found = await left(page, 'parts', css, { 'data-aparte-skin': 'neon', 'data-aparte-theme': 'dark' }, 'nord');
        expect(found.length).toBeGreaterThan(0);
        for (const one of found) expect(one).toMatch(/box-shadow: 255,74,66,1/);
    });
});

test.describe('a skin is read in a palette', () => {
    test.skip(({ browserName }) => browserName !== 'chromium', 'colours are worked out alike in the three browsers');

    // Each skin in one of them, and each of them on a skin: the ten come round.
    for (const [i, skin] of ['', ...SKINS].entries()) {
        for (const light of LIGHTS) {
            const palette = PALETTES[(i * 3 + (light === 'dark' ? 1 : 0)) % PALETTES.length]!;
            test(`${skin || 'the look of the kit'} in ${palette}, ${light}`, async ({ page }) => {
                const found: string[] = [];
                for (const scene of ['parts', 'chat', 'approval', 'questions', 'shell', 'row menu', 'prose', 'beside the thread']) {
                    await drawScene(page, js, `${whole}${sheet('skins', skin)}${sheet('palettes', palette)}`, scene);
                    await wear(page, { 'data-aparte-skin': skin || null, 'data-aparte-palette': palette, 'data-aparte-theme': light });
                    await page.evaluate(AXE);
                    found.push(...(await unread(page)).map((one) => `${scene}: ${one}`));
                }
                expect([...new Set(found)]).toEqual([]);
            });
        }
    }
});
