/* global document, getComputedStyle */
/*
 * public-knobs.mjs — does every public setting still set something?
 *
 * Each `--aparte-*` name of the frozen surface takes an absurd value, one at a time, where an app
 * puts it: on the page and on the chat. A setting acts when one box of one scene is drawn otherwise.
 * `tests/public-knobs.json` holds the names that acted before the 2.0 look came in; the test reads
 * them back. A name leaves that list when it leaves the frozen surface, or with its reason beside it.
 *
 *   pnpm --filter @aparte/core build && pnpm --filter @aparte/kit build
 *   node e2e/tools/public-knobs.mjs [sheet.css] [core/dist] [--write]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { coreInPage, drawScene, SCENES } from './scenes.mjs';

const root = path.resolve(import.meta.dirname, '../..');
export const frozenNames = () => JSON.parse(readFileSync(path.join(root, 'apps/docs/src/data/frozen-surface.json'), 'utf8')).tokens;

/** A value no design has, of the kind the name asks for; nothing for what a still page cannot show. */
export function absurdValue(name) {
    if (/duration|delay|ease$/.test(name)) return null;
    if (/shadow$|ring$/.test(name)) return '0 0 7px 3px red';
    if (/z-(raised|floating|dropdown)$/.test(name)) return '77';
    if (/family$/.test(name)) return 'fantasy';
    if (/weight/.test(name)) return '100';
    if (/line-height/.test(name)) return '3.3';
    if (/ink-flip$/.test(name)) return '.01';
    if (/ratio$|scale$|share$|floor$|opacity$|ink-l$|ink-dark$/.test(name)) return '.777';
    if (/tint$/.test(name) && /mark/.test(name)) return '77%';
    if (/image-(user|assistant)$/.test(name)) return 'linear-gradient(red, blue)';
    if (/min-width/.test(name)) return '333px';
    if (/scrim$/.test(name) && /thumb/.test(name)) return 'linear-gradient(red, blue)';
    if (/(size|radius|width|height|gap|padding|margin|indent|offset|inset|room|unit|thickness|distance|padding-(block|inline|x|y)|position|min|max|step-underline|hit-area|bar|minimum|share)(-(sm|md|lg|xl|xs|2xs|2xl|full|assistant|\d))?$|space-\d$|radius-/.test(name)) return '37px';
    return 'rgb(1, 200, 3)';
}

/** In the page: which of these names move one box. The value goes on the root and on the chat, at the weight an app has. */
const actInPage = (asked) => {
    const PROPS = ['paddingTop', 'paddingLeft', 'paddingRight', 'marginTop', 'marginBottom', 'marginLeft', 'borderTopLeftRadius', 'borderBottomRightRadius', 'borderTopWidth', 'borderTopColor', 'borderLeftWidth', 'borderLeftColor',
        'borderBottomWidth', 'fontSize', 'fontFamily', 'fontWeight', 'lineHeight', 'color', 'backgroundColor', 'backgroundImage', 'boxShadow', 'rowGap', 'columnGap', 'width', 'height', 'minWidth', 'maxWidth', 'maxHeight', 'opacity',
        'outlineWidth', 'outlineOffset', 'outlineColor', 'textDecorationColor', 'textDecorationThickness', 'textUnderlineOffset', 'zIndex', 'strokeWidth', 'top', 'right', 'bottom', 'left', 'gridTemplateColumns', 'content'];
    const boxes = [...document.body.querySelectorAll('*')].filter((el) => !el.closest('svg') || el.localName === 'svg' || el.closest('.aparte-context, aparte-progress-spinner'));
    // The colours of a pseudo-element of the browser's own (a scrollbar, a slider's thumb) are read by their names.
    const PSEUDO = ['', '::before', '::after'];
    const draw = () => boxes.map((el) => PSEUDO.map((pseudo) => {
        const style = getComputedStyle(el, pseudo || null);
        return pseudo && (style.content === 'none' || style.content === 'normal') ? '' : PROPS.map((prop) => style[prop]).join('|');
    }).join('~'));
    let rest = draw();
    const sheet = document.head.appendChild(document.createElement('style'));
    const acted = [];
    for (const [name, value] of asked) {
        sheet.textContent = `:root, aparte-chat { ${name}: ${value}; }`;
        const now = draw();
        const moved = () => now.some((one, i) => one !== rest[i]);
        if (!moved()) continue;
        // Something else may have moved the page meanwhile (a height the chat measured): judged against the page at rest, now.
        sheet.textContent = '';
        rest = draw();
        if (moved()) acted.push(name);
    }
    sheet.remove();
    return acted;
};

/**
 * The names that act on at least one scene, under `sheet`. `open` gives a page of its own to each of
 * the scenes read side by side; `skin` turns the signature off, as any skin does.
 */
export async function knobsThatAct({ open, js, sheet, names, skin, scenes = Object.keys(SCENES), side = 4 }) {
    const left = new Set(names.filter((name) => absurdValue(name)));
    const acted = new Set();
    // Then the parts again in the dark: an ink that only a pale fill takes.
    const queue = [...scenes, 'parts|dark'];
    await Promise.all(Array.from({ length: side }, async () => {
        const page = await open();
        for (let scene = queue.shift(); scene && left.size; scene = queue.shift()) {
            const [name, dark] = scene.split('|');
            await drawScene(page, js, sheet, name);
            if (dark) await page.evaluate(() => { document.documentElement.dataset.aparteTheme = 'dark'; });
            if (skin) await page.evaluate((name) => { document.documentElement.dataset.aparteSkin = name; }, skin);
            for (const name of await page.evaluate(actInPage, [...left].map((one) => [one, absurdValue(one)]))) { acted.add(name); left.delete(name); }
        }
        await page.close();
    }));
    return acted;
}

if (process.argv[1] === import.meta.filename) {
    const write = process.argv.includes('--write');
    const [sheet = 'packages/plugins/kit/dist/index.css', dist] = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
    const { chromium } = await import('@playwright/test');
    const browser = await chromium.launch({ headless: true });
    const names = frozenNames();
    const js = await (dist ? coreInPage(path.resolve(dist)) : coreInPage());
    const open = () => browser.newPage({ viewport: { width: 1000, height: 800 }, reducedMotion: 'reduce' });
    const acted = await knobsThatAct({ open, js, sheet: readFileSync(sheet, 'utf8'), names, side: 8 });
    await browser.close();
    const still = names.filter((name) => !absurdValue(name));
    console.log(`${names.length} public names, ${still.length} a still page cannot show, ${acted.size} act.`);
    const file = path.join(root, 'e2e/tests/public-knobs.json');
    if (write) writeFileSync(file, `${JSON.stringify({ acted: names.filter((name) => acted.has(name)) }, null, 4)}\n`);
    else console.log(`silent: ${names.filter((name) => absurdValue(name) && !acted.has(name)).join(' ')}`);
}
