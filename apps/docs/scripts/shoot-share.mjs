/**
 * What a shared link shows. Every page's card is made while the site is built, title and
 * description read from the page (src/pages/og/[...slug].ts); this draws what those cards stand
 * on, and the home's own, which shows the chat instead of describing it:
 *
 *   src/assets/share-ground.png   1200×630, the page's ground between the two parentheses
 *   src/assets/share-name.png     the name, as the header writes it
 *   public/home/share.png         1200×630, the home's title over three of its chats
 *   public/shots/2/kits.png       the three chats alone, for the README; kits-dark.png the same at night
 *
 * Run it after a colour, a face or the home's pictures change (scripts/shoot-home.mjs first), and
 * commit the pictures:
 *
 *   node apps/docs/scripts/shoot-share.mjs
 */
// The function passed to `evaluate` runs in the page.
/* global document */
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS, EDITION, SHARE, chromium, savePicture, shareCss } from './lib/shoot.mjs';
import { LANDING_CARD_TITLE } from '../src/data/landing-meta.ts';

const NAME = '<span class="name"><i>(</i>aparté<i>)</i></span>';
const picture = (path) => `data:image/webp;base64,${readFileSync(join(DOCS, 'public', path)).toString('base64')}`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: SHARE });
async function draw(body, css = '', on = page) {
    await on.setContent(`<!doctype html><html lang="en"><head><style>${shareCss()}${css}</style></head><body>${body}</body></html>`);
    await on.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((img) => img.decode())); });
}

const WORLDS = `
     .worlds { display: grid; grid-template-columns: repeat(3, 1fr); height: 460px }
     .world { position: relative; padding: 30px 46px 0; overflow: hidden }
     .world img { display: block; width: 100%; border-radius: 18px 18px 0 0; box-shadow: 0 30px 60px -30px rgb(31 26 43 / 45%) }
     .world--before { background: #dfe0e6 } .world--middle { background: #ecc683 } .world--after { background: #cbbaf2 }
     .world--middle::before, .world--middle::after { content: ''; position: absolute; inset-block: 14px -300px; width: 46px; border: 0 solid #b07d33 }
     .world--middle::before { left: 20px; border-left-width: 9px; border-radius: 46px 0 0 46px / 50% 0 0 50% }
     .world--middle::after { right: 20px; border-right-width: 9px; border-radius: 0 46px 46px 0 / 0 50% 50% 0 }`;

mkdirSync(join(DOCS, 'src/assets'), { recursive: true });
await draw('');
await savePicture(join(DOCS, 'src/assets/share-ground.png'), await page.screenshot());

await draw(NAME, 'body { background: none } body::before, body::after { display: none }');
await savePicture(join(DOCS, 'src/assets/share-name.png'), await page.locator('.name').screenshot({ omitBackground: true }));

// The three chats of the home's first screen, in its three colours, one between the parentheses.
const chat = (kit, world, theme) => `<div class="world world--${world}"><img src="${picture(`home/hero-${kit}-approval-${theme}.webp`)}"></div>`;
const worlds = (theme) => `<div class="worlds">${chat('shadcn', 'before', theme)}${chat('aparte', 'middle', theme)}${chat('material', 'after', theme)}</div>`;
await draw(
    `${NAME}<h1>${LANDING_CARD_TITLE}</h1>${worlds('light')}`,
    `body { display: block; padding: 34px 0 0; text-align: center }
     body::before, body::after { display: none }
     .name { font-size: 34px }
     h1 { margin: 12px 0 26px; font-size: 58px }${WORLDS}`,
);
await savePicture(join(DOCS, 'public/home/share.png'), await page.screenshot());

// The same three, whole and at twice the pixels.
const wide = await browser.newPage({ viewport: { width: 1248, height: 562 }, deviceScaleFactor: 2 });
for (const theme of ['light', 'dark']) {
    await draw(worlds(theme), `body { display: block; background: none; width: auto; height: auto } body::before, body::after { display: none }${WORLDS}
        .worlds { width: 1248px; height: 562px } .world { padding: 34px 34px 0 } .world img { border-radius: 18px }
        .world--middle::before, .world--middle::after { inset-block: 20px } .world--middle::before { left: 8px } .world--middle::after { right: 8px }`, wide);
    await savePicture(join(DOCS, 'public/shots', EDITION, theme === 'light' ? 'kits.png' : 'kits-dark.png'), await wide.screenshot());
}
await browser.close();
