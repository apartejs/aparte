/*
 * sheet-diff.mjs — do two sheets draw the chat alike, property by property?
 *
 * Every scene, light and dark, at rest, and with every element hovered, focused then pressed; on
 * the core built here, in Chromium. Run by hand, when rules move from one sheet to another:
 *
 *   pnpm --filter @aparte/core build
 *   node e2e/tools/sheet-diff.mjs <before.css> <after.css>
 */
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { coreInPage, drawScene, readStyles, SCENES, setSheet, STATES, styleChanges } from './scenes.mjs';

const [before, after] = process.argv.slice(2);
if (!after) {
    console.error('usage: node e2e/tools/sheet-diff.mjs <before.css> <after.css>');
    process.exit(1);
}
const sheets = [before, after].map((file) => readFileSync(file, 'utf8'));
const FORCED = { 'at rest': [], hovered: ['hover'], focused: ['focus', 'focus-visible'], pressed: ['hover', 'active'] };
const js = await coreInPage();
const browser = await chromium.launch({ headless: true });

/** Hold every element of the page in a state, as the developer tools do. */
async function force(devtools, states) {
    const { root } = await devtools.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await devtools.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[class*="aparte-"]' });
    for (const nodeId of nodeIds) await devtools.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states });
}

async function compare({ scene, state, dark, phone }) {
    const page = await browser.newPage({
        viewport: phone ? { width: 400, height: 800 } : { width: 1000, height: 800 }, hasTouch: Boolean(phone), isMobile: Boolean(phone),
        colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce',
    });
    const found = [];
    let read = 0;
    try {
        await drawScene(page, js, sheets[0], scene);
        if (state) await STATES[state](page);
        const devtools = await page.context().newCDPSession(page);
        await devtools.send('DOM.enable');
        await devtools.send('CSS.enable');
        for (const [name, states] of Object.entries(state ? { 'at rest': [] } : FORCED)) {
            await setSheet(page, sheets[0]);
            await force(devtools, states);
            const was = await readStyles(page);
            await setSheet(page, sheets[1]);
            read += was.length;
            for (const change of styleChanges(was, await readStyles(page))) found.push(`${name}: ${change}`);
        }
    } finally {
        await page.close();
    }
    return { found, read };
}

const plan = [
    ...Object.keys(SCENES).flatMap((scene) => [{ scene }, { scene, dark: true }]),
    ...['chat', 'shell', 'launcher'].map((scene) => ({ scene, phone: true })),
    ...Object.keys(STATES).map((state) => ({ scene: 'branches', state })),
];
let [changes, read] = [0, 0];
// Four at a time: each page holds its own.
const queue = [...plan];
await Promise.all(Array.from({ length: 4 }, async () => {
    for (let one = queue.shift(); one; one = queue.shift()) {
        const name = [one.scene, one.state, one.dark && 'dark', one.phone && 'phone'].filter(Boolean).join(', ');
        const { found, read: elements } = await compare(one);
        read += elements;
        changes += found.length;
        if (found.length) console.log(`${name}: ${found.length} changes\n  ${found.slice(0, 6).join('\n  ')}`);
    }
}));
await browser.close();
console.log(`${changes} changes over ${plan.length} scenes, ${read} elements read.`);
// A run that read little has not looked.
if (read < 5000) { console.error('Too few elements were read: a scene is not drawn.'); process.exit(1); }
process.exit(changes ? 1 : 0);
