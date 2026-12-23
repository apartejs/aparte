/* global window, document */
/*
 * kit-thread.mjs — what a kit costs in a transcript of 1,000 messages.
 *
 * The same chat drawn by several kits, in Chromium, a new page each time and the kits alternated,
 * the browser's elements ("native") among them: a kit is judged against native in the same run.
 * Run by hand on a quiet machine; it judges nothing in CI, since a millisecond there means little.
 *
 *   E2E_ONLY=kit-vanilla pnpm --filter @aparte-workspace/e2e exec playwright test --list   # its port
 *   node e2e/perf/kit-thread.mjs [passes] native=<url> vanilla=<url> shadcn=<url>
 *
 * Each address is the `/` of an `apps/examples/kit-*` app, which exposes `window.realchat`
 * (`e2e/kit/realchat.ts`). What is asked of a kit:
 *
 *   scrolling 200 px a frame     the worst frame 50 ms, and no visible row left empty
 *   jumping 700 px a frame       1 % of the frames at most show an empty row
 *   opening the thread           its visible rows ready within 200 ms of native
 *   up to the top and back       the same nodes, to 5 %
 *   a reply of 300 chunks        no component of the kit drawn again
 *   a navigation of the app      10 % slower at most while a role changes every 50 ms
 *                                (a page that has one exposes `realchat.navigate(every)`)
 */
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const passes = Number(args.find((a) => /^\d+$/.test(a)) ?? 5);
const kits = args.filter((a) => a.includes('=')).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
if (!kits.some(([name]) => name === 'native') || kits.length < 2) {
    console.error('usage: node e2e/perf/kit-thread.mjs [passes] native=<url> <kit>=<url> …');
    process.exit(1);
}
const MESSAGES = 1000;
const CHUNKS = 300;

const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
const say = (values, digits = 0) => `${middle(values).toFixed(digits)} [${Math.min(...values).toFixed(digits)}-${Math.max(...values).toFixed(digits)}]`;

const browser = await chromium.launch({ headless: true });
const seen = Object.fromEntries(kits.map(([name]) => [name, []]));
for (let i = 0; i < passes; i++) {
    for (const [name, url] of i % 2 ? [...kits].reverse() : kits) {
        const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
        page.on('pageerror', (error) => console.log(name, error.message));
        await page.goto(url);
        await page.waitForFunction(() => document.documentElement.dataset.realchat === 'ready');
        // A small thread first, so what the page does once is not counted.
        await page.evaluate(() => window.realchat.load(20));
        await page.waitForTimeout(300);
        const { ready } = await page.evaluate((n) => window.realchat.load(n), MESSAGES);
        await page.waitForTimeout(500);
        const before = await page.evaluate(() => window.realchat.count().nodes);
        const wheel = await page.evaluate(() => window.realchat.tour(200));
        const jump = await page.evaluate(() => window.realchat.tour(700));
        // What is far away is taken down after a moment.
        await page.waitForTimeout(1000);
        const after = await page.evaluate(() => window.realchat.count().nodes);
        const drawn = await page.evaluate((n) => window.realchat.stream(n), CHUNKS);
        const alone = await page.evaluate(() => window.realchat.navigate?.(0) ?? null);
        const busy = await page.evaluate(() => window.realchat.navigate?.(50) ?? null);
        seen[name].push({ ready, wheel, jump, nodes: after / before - 1, drawn, slower: alone && busy ? busy / alone - 1 : null });
        await page.close();
    }
}
await browser.close();

const native = middle(seen.native.map((r) => r.ready));
let short = false;
for (const [name, runs] of Object.entries(seen)) {
    const late = middle(runs.map((r) => r.ready)) - native;
    const empty = middle(runs.map((r) => r.jump.empty / r.jump.images));
    const checks = [
        ['wheel, worst frame', `${say(runs.map((r) => r.wheel.worst))} ms`, middle(runs.map((r) => r.wheel.worst)) <= 50],
        ['wheel, empty frames', say(runs.map((r) => r.wheel.empty)), middle(runs.map((r) => r.wheel.empty)) === 0],
        ['jump, empty frames', `${(empty * 100).toFixed(1)} %`, empty <= 0.01],
        ['rows ready', `${say(runs.map((r) => r.ready))} ms (native ${late >= 0 ? '+' : ''}${late.toFixed(0)})`, late <= 200],
        ['nodes, there and back', `${(middle(runs.map((r) => r.nodes)) * 100).toFixed(1)} %`, Math.abs(middle(runs.map((r) => r.nodes))) <= 0.05],
        ['drawn again by a reply', say(runs.map((r) => r.drawn)), middle(runs.map((r) => r.drawn)) === 0],
    ];
    const slower = runs.map((r) => r.slower).filter((r) => r !== null);
    if (slower.length) checks.push(['navigation', `${(middle(slower) * 100).toFixed(1)} % slower`, middle(slower) <= 0.1]);
    console.log(`\n${name}, ${passes} passes`);
    for (const [what, value, held] of checks) {
        if (!held && name !== 'native') short = true;
        console.log(`  ${held ? 'held ' : 'SHORT'} ${what.padEnd(24)} ${value}`);
    }
}
process.exit(short ? 1 : 0);
