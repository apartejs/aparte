/**
 * Pictures of every card, taken from the live demos, for the places that cannot run one.
 *
 * Why: asked whether aparté draws weather cards, an assistant answered with image-search
 * results — other sites' widgets, under a badge saying "native to aparté". It found none of
 * ours. The card pages are live demos in frames (no `<img>` to index), their og:image was a
 * title card, and the plugin's README had no picture. This writes, per card page:
 *
 *   public/cards/2/<card>.png        light, the card alone — the page's poster, the README
 *   public/cards/2/<card>-dark.png   dark, the same
 *   public/cards/2/<card>-og.png     1200×630, the card and its name — the og:image
 *
 * The demo shot is the page's `<Variant … poster="<card>">`, the one the picture sits under, so
 * the two cannot disagree.
 *
 * Run it against a docs server (`pnpm run docs`, or a built site under `astro preview`) after a
 * card's look changes, and commit the pictures:
 *
 *   node apps/docs/scripts/shoot-cards.mjs [base-url]     (default http://localhost:4321)
 *
 * Playwright comes from the e2e workspace, which installs it with its browsers; the browser
 * setup and the shot itself are shared with shoot-pictures.mjs, in lib/shoot.mjs.
 */
// The function passed to `evaluate` runs in the page.
/* global document */
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDITION, SHARE, chromium, newShotPage, openDemo, settle, savePicture, shareCss, shootElement } from './lib/shoot.mjs';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.argv[2] ?? 'http://localhost:4321').replace(/\/$/, '');
const PAGES = join(DOCS, 'src/content/docs/components');
const OUT = join(DOCS, 'public/cards', EDITION);

/** `[{ card: 'weather', title: 'Weather card', demo: 'card-weather' }]`, from the pages themselves. */
export function cardPages() {
    return readdirSync(PAGES)
        .filter((file) => file.endsWith('-card.mdx'))
        .map((file) => {
            const source = readFileSync(join(PAGES, file), 'utf8');
            const card = file.replace(/-card\.mdx$/, '');
            const demo = new RegExp(`<Variant id="([\\w-]+)" poster="${card}"`).exec(source)?.[1];
            const title = /^title:\s*(.+)$/m.exec(source)?.[1]?.trim();
            if (!demo || !title) throw new Error(`${file}: no <Variant poster="${card}"> or no title`);
            return { card, title, demo };
        });
}

async function shootCard(page, demo, scheme, target = '.aparte-rich-card', css = '') {
    await openDemo(page, BASE, demo, scheme);
    // A reply that streams draws its card as a skeleton first: wait for it to settle.
    await settle(page, target);
    return shootElement(page, target, { css });
}

/** The card on the ground of every shared link (`shareCss`), its name beside it. */
function stage(png, title) {
    return `<!doctype html><html><head><style>${shareCss()}
        body { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 40px; padding: 0 112px }
        img { display: block; max-height: 540px; max-width: 580px }
        p { margin-top: 18px; white-space: nowrap }
    </style></head><body>
        <div><h1>${title}</h1><p>aparté · @aparte/plugin-cards</p></div>
        <img src="data:image/png;base64,${png.toString('base64')}">
    </body></html>`;
}

async function main() {
    mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch();
    // English dates and numbers, one time zone and one moment, whatever the machine: the cards format with `Intl`.
    const page = await newShotPage(browser);
    const og = await browser.newPage({ viewport: SHARE });
    for (const { card, title, demo } of cardPages()) {
        const light = await shootCard(page, demo, 'light');
        await savePicture(join(OUT, `${card}.png`), light);
        await savePicture(join(OUT, `${card}-dark.png`), await shootCard(page, demo, 'dark'));
        await og.setContent(stage(light, title));
        await og.evaluate(() => document.images[0].decode());
        await savePicture(join(OUT, `${card}-og.png`), await og.screenshot());
        console.log(`[shoot-cards] ${card} (${demo})`);
    }
    await browser.close();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
