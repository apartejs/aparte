/* global OffscreenCanvas, createImageBitmap */
/*
 * sheet-shots.mjs — is the chat drawn as the last release drew it, to the pixel?
 *
 * The same scenes on two builds of core, in Chromium, light and dark: the last 1.x published and
 * this checkout. Run by hand; what differs is written beside, before and after.
 *
 *   npm pack @aparte/core@1 @aparte/engine@1      # in a folder of yours, then unpack both
 *   pnpm --filter @aparte/core build
 *   node e2e/tools/sheet-shots.mjs <core dist, before> <engine dist, before> <folder for the pictures>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { coreInPage, drawScene, SCENES, STATES } from './scenes.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const [coreBefore, engineBefore, out] = process.argv.slice(2);
if (!out) {
    console.error('usage: node e2e/tools/sheet-shots.mjs <core dist, before> <engine dist, before> <folder for the pictures>');
    process.exit(1);
}
mkdirSync(out, { recursive: true });
const BUILDS = {
    before: { core: path.resolve(coreBefore), engine: path.resolve(engineBefore) },
    after: { core: path.join(root, 'packages/core/dist'), engine: path.join(root, 'packages/engine/dist') },
};
for (const build of Object.values(BUILDS)) {
    build.js = await coreInPage(build.core, build.engine);
    build.css = readFileSync(path.join(build.core, 'index.css'), 'utf8');
}

const browser = await chromium.launch({ headless: true });
async function shoot(build, scene, state, dark) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await drawScene(page, build.js, build.css, scene);
    if (state) await STATES[state](page);
    const picture = await page.screenshot();
    await page.close();
    if (errors.length) throw new Error(errors[0]);
    return picture;
}

const comparer = await browser.newPage();
/** How many pixels differ, how many of them a person would see, and the box they are in. */
const differ = (before, after) => comparer.evaluate(async (pair) => {
    const [a, b] = await Promise.all(pair.map(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
        context.drawImage(image, 0, 0);
        return { width: image.width, data: context.getImageData(0, 0, image.width, image.height).data };
    }));
    const box = { left: Infinity, top: Infinity, right: -1, bottom: -1 };
    let pixels = 0;
    let plain = 0;
    for (let i = 0; i < a.data.length; i += 4) {
        const by = Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c])));
        if (!by) continue;
        pixels++;
        if (by > 24) plain++;
        const [x, y] = [(i / 4) % a.width, Math.floor(i / 4 / a.width)];
        box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
    }
    return { pixels, plain, box };
}, [before.toString('base64'), after.toString('base64')]);

const plan = [
    ...Object.keys(SCENES).map((scene) => ({ scene, dark: false })),
    ...['chat', 'branches', 'row menu', 'open list', 'questions'].map((scene) => ({ scene, dark: true })),
    ...Object.keys(STATES).map((state) => ({ scene: 'branches', state, dark: false })),
];
let same = 0;
for (const { scene, state, dark } of plan) {
    const name = [scene, state, dark && 'dark'].filter(Boolean).join(', ');
    try {
        const [before, after] = [await shoot(BUILDS.before, scene, state, dark), await shoot(BUILDS.after, scene, state, dark)];
        const { pixels, plain, box } = await differ(before, after);
        if (!pixels) { same++; continue; }
        const file = path.join(out, name.replaceAll(/[ ,]+/g, '-'));
        writeFileSync(`${file}-before.png`, before);
        writeFileSync(`${file}-after.png`, after);
        console.log(`${name}: ${pixels} pixels, ${plain} a person would see, in ${box.left},${box.top} to ${box.right},${box.bottom}`);
    } catch (error) {
        console.log(`${name}: ${error.message.split('\n')[0]}`);
    }
}
console.log(`${same} of ${plan.length} pictures are the same to the pixel.`);
await browser.close();
