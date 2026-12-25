/**
 * The look a chat has when its app asks for none: the values are core's, the signature (the
 * parentheses, the lamp, the serif) is `@aparte/kit`'s. It stops at a skin, it steps back before the
 * look of an app, and it is read whatever the brand.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { coreInPage, drawScene, readStyles, SCENES, setSheet, styleChanges } from '../tools/scenes.mjs';

const at = (path: string): string => fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));
const built = (path: string): string => readFileSync(at(path), 'utf8').trimEnd();
// Read when a test runs: the list of the tests is asked for where nothing is built. The names come from the source.
let core = '', whole = '', unsigned = '';
test.beforeAll(() => {
    core = built('core/dist/index.css');
    whole = built('plugins/kit/dist/index.css');
    // The kit's sheet up to its signature, which closes it.
    unsigned = whole.slice(0, whole.indexOf(':where(:root),:host{--aparte-message-content-bg-user:'));
});
const skins = readdirSync(at('plugins/kit/src/styles/skins')).filter((file) => file.endsWith('.css')).map((file) => file.replace('.css', ''));
const skin = (name: string): string => built(`plugins/kit/dist/skins/${name}.css`);

const BUBBLE = '.aparte-message[data-role="user"] .aparte-message-content';

let js = '';
test.beforeAll(async () => { js = await coreInPage(); });
test.use({ viewport: { width: 1000, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

const wear = (page: Page, attributes: Record<string, string>): Promise<void> => page.evaluate((given) => {
    for (const [name, value] of Object.entries(given)) document.documentElement.setAttribute(name, value);
}, attributes);
/** The styles once two readings in a row are the same: a skin changes measures the chat answers in its own time, longer on a busy machine. */
const atRest = async (page: Page): Promise<Awaited<ReturnType<typeof readStyles>>> => {
    let last = await readStyles(page);
    for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(60);
        const next = await readStyles(page);
        if (styleChanges(last, next).length === 0) return next;
        last = next;
    }
    return last;
};
/** What an app adds to its own page, after our sheet. */
const app = (page: Page, css: string): Promise<unknown> => page.addStyleTag({ content: css });
/** A conversation of one question and one reply, and the list with one row open. */
const talk = (page: Page, sheet: string): Promise<void> => drawScene(page, js, sheet, 'beside the thread');
/** The two strokes beside the person's message, and the bubble under them. */
const message = (page: Page) => page.evaluate((selector) => {
    const box = [...document.querySelectorAll(selector)].at(-1)!;
    const words = box.querySelector('.aparte-content, .aparte-segments')!;
    const [style, inner, left, right] = [getComputedStyle(box), getComputedStyle(words), getComputedStyle(box, '::before'), getComputedStyle(box, '::after')];
    return {
        ground: style.backgroundColor, corner: style.borderTopLeftRadius, padding: style.paddingTop, inside: inner.marginLeft, family: inner.fontFamily, size: parseFloat(inner.fontSize),
        strokes: [left.borderInlineStartWidth, right.borderInlineEndWidth].map(parseFloat).filter((width) => width > 0).length,
    };
}, BUBBLE);

/** A colour as the screen shows it over what is behind it. */
const painted = (page: Page, colours: string[]): Promise<[number, number, number]> => page.evaluate((layers) => {
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    for (const colour of layers) { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); }
    const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!];
}, colours);
const contrast = (one: number[], other: number[]): number => {
    const light = (rgb: number[]): number => {
        const [r, g, b] = rgb.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [low, high] = [light(one), light(other)].sort((a, b) => a - b);
    return (high! + 0.05) / (low! + 0.05);
};

test('the signature closes the sheet of the kit, and core draws none of it', async ({ page }) => {
    expect(unsigned.length).toBeGreaterThan(100_000);
    expect(core).not.toMatch(/--aparte-paren\b|Palatino/);
    await talk(page, core);
    const drawn = await message(page);
    expect(drawn.strokes).toBe(0);
    expect(drawn.family).not.toMatch(/Palatino/);
    expect(drawn.ground, 'a neutral bubble').toBe('rgb(232, 228, 240)');
    await setSheet(page, whole);
    expect(await message(page)).toMatchObject({ strokes: 2, ground: 'rgba(0, 0, 0, 0)' });
});

for (const [scale, dir] of [[1.25, 'ltr'], [1.5, 'ltr'], [1.5, 'rtl']] as const) {
    test(`a parenthesis stays open on a screen at ${scale * 100} %, ${dir}`, async ({ browser }) => {
        const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: scale });
        const page = await context.newPage();
        await talk(page, whole);
        await page.evaluate((way) => { document.documentElement.dir = way; }, dir);
        await atRest(page);
        for (const target of dir === 'ltr' ? [BUBBLE, '.aparte-conv-item--active'] : [BUBBLE]) {
            const box = (await page.locator(target).last().boundingBox())!, [start, arc] = await page.locator(target).last().evaluate((el) => { const { insetInlineStart, width } = getComputedStyle(el, '::before'); return [parseFloat(insetInlineStart), parseFloat(width)] as const; });
            // Half way up, around the side the arc leaves open: the ground, and nothing else.
            const open = dir === 'ltr' ? box.x + start + arc : box.x + box.width - start - arc;
            const shot = (await page.screenshot({ clip: { x: open - 1.6, y: box.y + box.height / 2 - 1, width: 2.4, height: 2 } })).toString('base64');
            const lines = await page.evaluate(async (png) => {
                const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), pen = new OffscreenCanvas(picture.width, 1).getContext('2d')!;
                pen.drawImage(picture, 0, 0);
                const { data } = pen.getImageData(0, 0, picture.width, 1), ground = data[0]!;
                return Array.from({ length: picture.width }, (_, x) => Math.abs(data[x * 4]! - ground)).filter((gap) => gap > 6).length;
            }, shot);
            expect(lines, target).toBe(0);
        }
        await context.close();
    });
}

for (const name of skins) {
    for (const theme of ['light', 'dark']) {
        test(`${name}, ${theme}: not one style moves with the signature loaded or not`, async ({ page }) => {
            // Five pages, each read whole at least four times: more than the usual time on a CI machine.
            test.setTimeout(150_000);
            const css = skin(name);
            for (const scene of ['beside the thread', 'shell', 'one', 'prose', 'parts'] satisfies (keyof typeof SCENES)[]) {
                await drawScene(page, js, `${unsigned}\n${css}`, scene);
                await wear(page, { 'data-aparte-skin': name, 'data-aparte-theme': theme });
                // Given again once the skin is on, as the other one will be: the message box measures its text when a sheet comes.
                await setSheet(page, `${unsigned}\n${css}`);
                const without = await atRest(page);
                await setSheet(page, `${whole}\n${css}`);
                expect(styleChanges(without, await atRest(page)), scene).toEqual([]);
            }
        });
    }
}

test('a chat in a skin of its own, in a page that wears none, has no parenthesis', async ({ page }) => {
    await talk(page, whole);
    expect((await message(page)).strokes).toBe(2);
    await page.evaluate(() => { document.querySelector<HTMLElement>('aparte-chat')!.dataset.aparteSkin = 'theirs'; });
    expect(await message(page)).toMatchObject({ strokes: 0, ground: 'rgb(232, 228, 240)' });
});

test('a value an app sets on the root wins, sheet after sheet', async ({ page }) => {
    await talk(page, whole);
    const read = () => page.evaluate(() => {
        const style = getComputedStyle(document.querySelector('aparte-chat')!);
        return ['--aparte-primary', '--aparte-border', '--aparte-text', '--aparte-radius-unit', '--aparte-space-unit', '--aparte-font-scale', '--aparte-menu-shadow', '--aparte-icon-stroke', '--aparte-title-family']
            .map((name) => style.getPropertyValue(name).trim());
    });
    const theirs = ['#0055aa', '#cccccc', '#101010', '1px', '3px', '0.92', 'none', '2px', 'Verdana'];
    expect((await read()).filter((value, i) => value === theirs[i])).toEqual([]);
    // Before our sheet, as an app that writes its own first does.
    await page.evaluate((css) => { document.head.insertAdjacentHTML('afterbegin', `<style>${css}</style>`); },
        `:root { --aparte-primary: #0055aa; --aparte-border: #cccccc; --aparte-text: #101010; --aparte-radius-unit: 1px; --aparte-space-unit: 3px; --aparte-font-scale: 0.92; --aparte-menu-shadow: none; --aparte-icon-stroke: 2px; --aparte-title-family: Verdana; }`);
    expect(await read()).toEqual(theirs);
});

for (const brand of ['#7a4d08', '#f2c200', '#12326b', '#ff3d00']) {
    for (const theme of ['light', 'dark']) {
        test(`with ${brand}, ${theme}, the parenthesis and a tick are seen, and text is read under the lamp`, async ({ page }) => {
            await drawScene(page, js, whole, 'beside the thread');
            await app(page, `:root, aparte-chat { --aparte-primary: ${brand}; }`);
            await wear(page, { 'data-aparte-theme': theme });
            const seen = await page.evaluate((selector) => {
                const style = getComputedStyle(document.querySelector('aparte-chat')!);
                const box = document.body.appendChild(document.createElement('input'));
                box.type = 'checkbox'; box.checked = true; box.className = 'aparte-checkbox aparte-checkbox--primary';
                const ink = document.body.appendChild(document.createElement('i'));
                ink.className = 'aparte-btn aparte-btn--solid aparte-btn--primary';
                const lamp = document.querySelector('.aparte-app-shell')!.appendChild(document.createElement('i'));
                lamp.style.color = 'var(--aparte-lamp)';
                return {
                    page: style.getPropertyValue('--aparte-bg'), text: style.getPropertyValue('--aparte-text'), muted: style.getPropertyValue('--aparte-text-muted'),
                    stroke: getComputedStyle([...document.querySelectorAll(selector)].at(-1)!, '::before').borderInlineStartColor,
                    open: getComputedStyle(document.querySelector('.aparte-conv-item--active')!, '::before').borderInlineStartColor,
                    fill: getComputedStyle(box).backgroundColor, solid: getComputedStyle(ink).backgroundColor, on: getComputedStyle(ink).color, lamp: getComputedStyle(lamp).color,
                };
            }, BUBBLE);
            const grounds = [await painted(page, [seen.page]), await painted(page, [seen.page, seen.lamp])];
            for (const ground of grounds) {
                expect(contrast(await painted(page, [seen.stroke]), ground), 'the parenthesis').toBeGreaterThan(3);
                expect(contrast(await painted(page, [seen.open]), ground), 'the open conversation').toBeGreaterThan(3);
                expect(contrast(await painted(page, [seen.text]), ground), 'the text').toBeGreaterThan(4.5);
                expect(contrast(await painted(page, [seen.muted]), ground), 'the muted text').toBeGreaterThan(4.5);
            }
            expect(contrast(await painted(page, [seen.solid]), await painted(page, [seen.on])), 'the ink on the brand').toBeGreaterThan(3);
            expect(seen.fill, 'a ticked box takes the brand').toBe(seen.solid);
        });
    }
}

test("a host's own bubble stays whole", async ({ page }) => {
    await talk(page, whole);
    // The colour on the root alone: it arrives.
    await app(page, ':root { --aparte-message-content-bg-user: #e8e8e8; } aparte-chat { --aparte-message-content-radius: 5px; }');
    const theirs = await message(page);
    expect(theirs).toMatchObject({ ground: 'rgb(232, 232, 232)', corner: '5px', strokes: 0, inside: '0px' });
    expect(theirs.family).not.toMatch(/Palatino/);
    // Transparent is a look too.
    await app(page, 'aparte-chat { --aparte-message-content-bg-user: transparent; }');
    expect((await message(page)).strokes).toBe(0);
});

test.describe('in forced colours', () => {
    test.use({ contextOptions: { forcedColors: 'active', reducedMotion: 'reduce' } });
    test('the message keeps its two strokes, and the open conversation too', async ({ page }) => {
        await talk(page, whole);
        expect((await message(page)).strokes).toBe(2);
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('.aparte-conv-item--active')!, '::before').borderInlineStartWidth)).not.toBe('0px');
    });
});

test('a smaller chat is smaller everywhere', async ({ page }) => {
    await drawScene(page, js, whole, 'prose');
    const sizes = () => page.evaluate((selector) => {
        const px = (el: Element): number => parseFloat(getComputedStyle(el).fontSize);
        const reply = document.querySelector('.aparte-segment-content')!;
        return { said: px(document.querySelector(`${selector} :is(.aparte-content, .aparte-segments)`)!), titles: ['h1', 'h2', 'h3', 'blockquote'].map((tag) => px(reply.querySelector(tag)!)), reply: px(reply.querySelector('p')!) };
    }, BUBBLE);
    const [was, ratios] = [await sizes(), (all: Awaited<ReturnType<typeof sizes>>) => [all.said, ...all.titles].map((one) => +(one / all.reply).toFixed(2))];
    await app(page, 'aparte-chat { --aparte-content-font-size: 14px; }');
    const now = await sizes();
    expect(now.reply).toBe(14);
    expect(now.reply).toBeLessThan(was.reply);
    expect(ratios(now)).toEqual(ratios(was));
});

test("other scripts keep the chat's typeface", async ({ page }) => {
    await talk(page, whole);
    const family = await page.evaluate(() => getComputedStyle(document.querySelector('aparte-chat')!).getPropertyValue('--aparte-title-family').trim());
    expect(family).toMatch(/system-ui, sans-serif$/);
    expect(family).not.toMatch(/(^|, )serif/);
});

test.describe('moving', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });
    const lengths = (page: Page): Promise<string[]> => page.evaluate(() => {
        const style = getComputedStyle(document.querySelector('aparte-chat')!);
        return ['fast', 'base', 'slow', 'slower'].map((name) => style.getPropertyValue(`--aparte-duration-${name}`).trim()).concat(style.getPropertyValue('--aparte-ease').trim())
            .map((value) => (value.endsWith('ms') ? value : value.replace(/^([\d.]+)s$/, (_, n: string) => `${+(Number(n) * 1000).toFixed()}ms`)));
    });
    /** When each of the three dots of the wait starts, in milliseconds. */
    const dots = (page: Page): Promise<number[]> => page.evaluate(() => {
        document.body.innerHTML = '<div class="aparte-waiting"><span class="aparte-dots"><i class="aparte-dot"></i><i class="aparte-dot"></i><i class="aparte-dot"></i></span></div>';
        return [...document.querySelectorAll('.aparte-dot')].map((dot) => Math.round(parseFloat(getComputedStyle(dot).animationDelay) * 1000));
    });
    /** The scenes hold still, for pictures: this page does not. */
    const live = (page: Page, sheet: string): Promise<void> => page.setContent(`<!doctype html><style>${sheet}</style><body><aparte-chat></aparte-chat></body>`);

    test('three lengths under four names, on one curve; the dots leave at even steps', async ({ page }) => {
        await live(page, whole);
        expect(await lengths(page)).toEqual(['160ms', '160ms', '280ms', '480ms', expect.stringMatching(/^cubic-bezier\(0?\.2, ?0?\.9, ?0?\.25, ?1\)$/)]);
        expect(await dots(page)).toEqual([0, 150, 300]);
    });

    test('classic keeps the old timings', async ({ page }) => {
        const classic = { css: skin('classic') };
        await live(page, `${whole}\n${classic.css}`);
        await wear(page, { 'data-aparte-skin': 'classic' });
        expect(await lengths(page)).toEqual(['120ms', '150ms', '200ms', '300ms', 'ease']);
        expect(await dots(page)).toEqual([0, 150, 300]);
    });

    test('and less motion is less in classic too', async ({ browser }) => {
        const page = await browser.newPage({ reducedMotion: 'reduce' });
        await live(page, `${whole}\n${skin('classic')}`);
        await wear(page, { 'data-aparte-skin': 'classic' });
        expect((await lengths(page)).slice(0, 4)).toEqual(Array(4).fill(expect.stringMatching(/^0?\.01ms$/)));
        await page.close();
    });
});
