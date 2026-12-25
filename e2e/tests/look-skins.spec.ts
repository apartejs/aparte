/**
 * Every skin of `@aparte/kit` can be read: each part of the kit and of the chat, at rest and under
 * the pointer, by day and by night, and code in the skin's own colours.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene } from '../tools/scenes.mjs';

const at = (path: string): string => fileURLToPath(new URL(`../../packages/plugins/kit/${path}`, import.meta.url));
/** `classic` gives back the colours of the 1.x, as they were: nobody chooses them today. */
const SKINS = readdirSync(at('src/styles/skins')).map((file) => file.replace('.css', '')).filter((name) => name !== 'classic');
/** A skin of one light says so: its values hold whatever the theme around it. */
const lights = (skin: string): string[] => {
    const only = /\[data-aparte-theme\]\):not\(aparte-none\) \{\s*color-scheme: (light|dark);/.exec(readFileSync(at(`src/styles/skins/${skin}.css`), 'utf8'));
    return only ? [only[1]!] : ['light', 'dark'];
};
/** The parts of the kit, then the chat in each state that brings a colour of its own. */
const SCENES = ['parts', 'chat', 'branches', 'approval', 'questions', 'shell', 'row menu', 'prose', 'around', 'open list', 'beside the thread'];
const CODE = ['keyword', 'string', 'string-expression', 'constant', 'function', 'link'].map((token) => `--aparte-code-token-${token}`);
const MOVES = 'button, a[href], aparte-option, .aparte-menu__item, .aparte-conv-item, .aparte-elic-option, .aparte-field-choice, .aparte-tool-summary, .aparte-accordion__header, .aparte-field, .aparte-tabs__tab, .aparte-segmented__item';

const from = createRequire(import.meta.url);
const AXE = readFileSync(createRequire(from.resolve('@axe-core/playwright')).resolve('axe-core/axe.min.js'), 'utf8');

let js = '';
const sheets: Record<string, string> = {};
test.beforeAll(async () => {
    js = await coreInPage();
    const whole = readFileSync(at('dist/index.css'), 'utf8');
    for (const skin of SKINS) sheets[skin] = whole + readFileSync(at(`dist/skins/${skin}.css`), 'utf8');
});
// No trace: it copies the page at each of a hundred gestures, and a reading of twelve seconds took four minutes.
test.use({ trace: 'off', viewport: { width: 1000, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

/** What reads under 4.5 (3 for a large text) in `inside`. */
const unread = (page: Page, inside = 'body'): Promise<string[]> => page.evaluate(async (where) => {
    interface Node { html: string; target: string[]; any: { data?: { fgColor?: string; bgColor?: string; contrastRatio?: number } }[] }
    const { axe } = window as unknown as { axe: { run(where: string, options: object): Promise<Record<'violations' | 'incomplete', { nodes: Node[] }[]>> } };
    const { violations, incomplete } = await axe.run(where, { runOnly: ['color-contrast'], resultTypes: ['violations', 'incomplete'] });
    const plain = violations.flatMap((one) => one.nodes).map((node) => `${node.any[0]?.data?.fgColor} on ${node.any[0]?.data?.bgColor}: ${node.any[0]?.data?.contrastRatio} in ${node.html.slice(0, 120)}`);
    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const read = (color: string, ground = '#fff'): number[] => {
        for (const layer of [ground, color]) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
        return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb: number[]): number => {
        const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    // What axe leaves unread, over a gradient or a mark drawn by `::before`: against the first ground under it, at its worst colour.
    const unsure = incomplete.flatMap((one) => one.nodes).flatMap((node) => {
        const el = document.querySelector(node.target[0]!);
        const solid = (color: string): boolean => !/rgba|\/ /.test(color);
        /** The first full colour behind: an element's own, or the plate a skin draws in `::before` and names. */
        const behind = (from: Element | null): string => {
            for (let one = from; one; one = one.parentElement) {
                const style = getComputedStyle(one), plate = style.getPropertyValue('--aparte-skin-plate').trim();
                if (plate) return plate;
                if (solid(style.backgroundColor)) return style.backgroundColor;
            }
            return '#fff';
        };
        let under = el;
        while (under && !getComputedStyle(under).backgroundImage.includes('gradient') && !solid(getComputedStyle(under).backgroundColor)) under = under.parentElement;
        const stops = under && getComputedStyle(under).backgroundImage.match(/(?:rgba?|color|oklch|oklab)\([^)]+\)/g);
        const ground = behind(el);
        const grounds = stops?.length && !getComputedStyle(el!).getPropertyValue('--aparte-skin-plate') ? stops.map((stop) => `rgb(${read(stop, ground).join()})`) : [ground];
        if (!el) return [];
        const ink = light(read(getComputedStyle(el).color));
        const worst = Math.min(...grounds.map((ground) => {
            const [low, high] = [ink, light(read(ground))].sort((a, b) => a - b);
            return (high! + 0.05) / (low! + 0.05);
        }));
        return worst < 4.5 ? [`${worst.toFixed(2)} on ${grounds.join(' or ')} in ${el.outerHTML.slice(0, 120)}`] : [];
    });
    return [...plain, ...unsure];
}, inside);

test('there is a skin to read, and each is built', () => {
    expect(SKINS.length).toBeGreaterThanOrEqual(7);
    for (const skin of SKINS) expect(existsSync(at(`dist/skins/${skin}.css`)), skin).toBe(true);
});

test("a class of the app's on the chat beats every skin, whichever sheet is last", async ({ page }) => {
    for (const skin of SKINS) {
        for (const [onPage, onChat] of [[`data-aparte-skin="${skin}"`, ''], ['', `data-aparte-skin="${skin}"`]]) {
            await page.setContent(`<!doctype html><html ${onPage}><style>.mine { --aparte-primary: rgb(1, 2, 3); --aparte-font-scale: 3; --aparte-radius-unit: 7px; }</style><style>${sheets[skin]}</style><body><aparte-chat class="mine" ${onChat}></aparte-chat></body></html>`);
            const read = await page.evaluate(() => ['--aparte-primary', '--aparte-font-scale', '--aparte-radius-unit'].map((name) => getComputedStyle(document.querySelector('aparte-chat')!).getPropertyValue(name)));
            expect(read, skin).toEqual(['rgb(1, 2, 3)', '3', '7px']);
        }
    }
});

for (const skin of SKINS) {
    for (const mode of lights(skin)) {
        test.describe(`${skin}, ${mode}`, () => {
            // On the machine of the other light: what the skin forgot would show.
            test.use({ colorScheme: lights(skin).length > 1 ? (mode as 'light' | 'dark') : mode === 'light' ? 'dark' : 'light' });

            test('is read, at rest and under the pointer', async ({ page, browserName }) => {
                test.skip(browserName !== 'chromium', 'colours are worked out alike in the three browsers; this is a hundred readings');
                test.setTimeout(120_000);
                const found: string[] = [];
                for (const scene of SCENES) {
                    await drawScene(page, js, sheets[skin]!, scene);
                    await page.evaluate((name) => { document.documentElement.dataset.aparteSkin = name; }, skin);
                    await page.evaluate(AXE);
                    found.push(...(await unread(page)).map((one) => `${scene}: ${one}`));
                    // One of each kind: two rows of a menu are the same row.
                    const kinds = await page.evaluate((moves) => {
                        const seen = new Set<string>();
                        return [...document.querySelectorAll<HTMLElement>(moves)].flatMap((el, i) => {
                            const kind = `${el.localName}.${el.className}${el.getAttribute('aria-pressed') ?? ''}${el.getAttribute('aria-selected') ?? ''}${el.hasAttribute('data-active')}`;
                            const box = el.getBoundingClientRect();
                            if (seen.has(kind) || !el.textContent!.trim() || box.width < 2 || box.top < 0 || box.bottom > innerHeight || el.matches(':disabled')) return [];
                            seen.add(kind);
                            el.dataset['kind'] = String(i);
                            return [`[data-kind="${i}"]`];
                        });
                    }, MOVES);
                    for (const kind of kinds) {
                        const box = await page.locator(kind).boundingBox();
                        if (!box) continue;
                        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
                        found.push(...(await unread(page, kind)).map((one) => `${scene}, under the pointer: ${one}`));
                    }
                    await page.mouse.move(0, 0);
                }
                expect([...new Set(found)]).toEqual([]);
            });

            test('writes code in its own colours, which are read', async ({ page }) => {
                await page.setContent(`<!doctype html><html data-aparte-skin="${skin}"><style>${sheets[skin]}</style><body><aparte-chat></aparte-chat></body></html>`);
                const read = await page.evaluate((names) => {
                    const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
                    const chat = document.querySelector('aparte-chat')!;
                    const light = (name: string): number => {
                        const probe = chat.appendChild(document.createElement('i'));
                        probe.style.color = `var(${name}, #7f7f7f)`;
                        for (const layer of ['#fff', getComputedStyle(probe).color]) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); }
                        probe.remove();
                        const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
                    };
                    const ground = light('--aparte-code-bg');
                    return names.map((name) => {
                        const [low, high] = [ground, light(name)].sort((a, b) => a - b);
                        return { name, ratio: (high! + 0.05) / (low! + 0.05) };
                    });
                }, [...CODE, '--aparte-text', '--aparte-text-muted']);
                for (const { name, ratio } of read) expect(ratio, name).toBeGreaterThanOrEqual(4.5);
            });
        });
    }
}
