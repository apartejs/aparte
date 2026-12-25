/* global document, getComputedStyle, localStorage */
/*
 * board.mjs — before and after, side by side: one picture per group and per theme, and its measures.
 *
 *   node e2e/tools/board.mjs <before> <after> <outDir> [group ...] [--theme editor|admin|dense|<skin>]
 *
 * A side is an address (`https://apartejs.dev`) or a built site (`apps/docs/dist`). With no group it
 * takes them all; the groups are in `board-scenes.mjs`. `--theme` lays a client's sheet
 * (`client-themes/`) or one of our skins on both sides.
 *
 * `measures.json` counts what the chat is drawn with at 1440 px: sizes of text, shadows, corners,
 * lengths of motion, typefaces, sizes of icon. A text nobody sees is left out.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { GROUPS } from './board-scenes.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--theme');
const theme = at < 0 ? '' : args.splice(at, 2)[1];
const [before, after, out, ...asked] = args;
if (!out) { console.error('usage: node e2e/tools/board.mjs <before> <after> <outDir> [group ...] [--theme name]'); process.exit(1); }
const groups = asked.length ? asked : Object.keys(GROUPS);
mkdirSync(out, { recursive: true });
const here = import.meta.dirname;
const root = path.resolve(here, '../..');

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const servers = [];
async function serve(side) {
    if (/^https?:/.test(side)) return side.replace(/\/$/, '');
    if (!existsSync(path.join(side, 'index.html'))) throw new Error(`${side} is not a built site: no index.html`);
    const server = http.createServer((request, response) => {
        let file = path.join(side, decodeURIComponent(request.url.split('?')[0]));
        if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!existsSync(file)) { response.writeHead(404); response.end(); return; }
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
        response.end(readFileSync(file));
    });
    await new Promise((done) => server.listen(0, done));
    servers.push(server);
    return `http://localhost:${server.address().port}`;
}

/** The sheet of a client, or one of our skins with its attribute. */
const client = theme && path.join(here, 'client-themes', `${theme}.css`);
const skin = theme && !existsSync(client) ? path.join(root, 'packages/plugins/kit/dist/skins', `${theme}.css`) : '';
const dress = theme ? readFileSync(skin || client, 'utf8') : '';

const browser = await chromium.launch({ headless: true });
/** What one page shows: the picture of its part, and what it is drawn with. */
async function shoot(base, scene, mode) {
    const phone = scene.w < 600;
    const context = await browser.newContext({ viewport: { width: scene.w, height: scene.h }, deviceScaleFactor: 1, colorScheme: mode, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'Europe/Paris' });
    try {
        await context.addInitScript((value) => { try { localStorage.setItem('starlight-theme', value); } catch { /* a page with no storage follows the system */ } }, mode);
        // The audience is not ours to count here.
        await context.route((url) => url.hostname !== new URL(base).hostname, (route) => route.abort());
        const page = await context.newPage();
        await page.goto(base + (scene.url.startsWith('/') ? scene.url : `/preview/demo/${scene.url}/`), { waitUntil: 'load', timeout: 45_000 });
        await page.waitForTimeout(scene.wait ?? 900);
        if (dress) {
            await page.addStyleTag({ content: dress });
            if (skin) await page.evaluate((name) => { document.documentElement.dataset.aparteSkin = name; }, theme);
        }
        let note = '';
        if (scene.act) await scene.act(page).catch((error) => { note = String(error.message).split('\n')[0]; });
        await page.waitForTimeout(350);
        const measures = await page.evaluate(measure);
        // Held still for the picture: the lengths are read with the motion back.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        measures.motion = await page.evaluate(() => Object.fromEntries(['fast', 'base', 'slow', 'slower'].map((name) => [getComputedStyle(document.documentElement).getPropertyValue(`--aparte-duration-${name}`).trim(), 1])));
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const parts = [scene.clip ?? []].flat();
        const boxes = (await Promise.all(parts.map(async (one) => Promise.all((await page.locator(one).all()).map((el) => el.boundingBox()))))).flat().filter((box) => box && box.width > 4 && box.height > 4);
        const pad = scene.pad ?? 12;
        const clip = boxes.length ? {
            x: Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad), y: Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad),
            right: Math.min(scene.w, Math.max(...boxes.map((b) => b.x + b.width)) + pad), bottom: Math.min(scene.h, Math.max(...boxes.map((b) => b.y + b.height)) + pad),
        } : { x: 0, y: 0, right: scene.w, bottom: scene.h };
        const image = await page.screenshot({ clip: { x: clip.x, y: clip.y, width: Math.max(1, clip.right - clip.x), height: Math.max(1, clip.bottom - clip.y) } });
        return { image, width: clip.right - clip.x, note, measures };
    } finally {
        await context.close();
    }
}

/** In the page: what every box that shows is drawn with. */
function measure() {
    const found = { text: {}, shadows: {}, corners: {}, faces: {}, icons: {} };
    const count = (list, value) => { list[value] = (list[value] ?? 0) + 1; };
    for (const el of document.querySelectorAll('[class*="aparte-"], [class*="aparte-"] *, aparte-chat *')) {
        const box = el.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.opacity === '0') continue;
        if (el.localName === 'svg') { count(found.icons, `${Math.round(box.width * 10) / 10}`); continue; }
        if (el.closest('svg')) continue;
        if ([...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim())) { count(found.text, style.fontSize); count(found.faces, style.fontFamily.split(',')[0].replace(/["']/g, '')); }
        if (style.boxShadow !== 'none') count(found.shadows, style.boxShadow);
        const corner = style.borderTopLeftRadius;
        if (corner !== '0px' && (style.borderTopWidth !== '0px' || style.backgroundColor !== 'rgba(0, 0, 0, 0)')) count(found.corners, /%$|^\d{3,}/.test(corner) ? 'round' : corner);
    }
    return found;
}

const text = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** The two sides of every scene on one page, photographed: no picture library to install. */
async function compose(group, mode, rows) {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 });
    const figure = (shot) => `<div>${shot.note ? `<p class="note">${text(shot.note)}</p>` : ''}<img style="max-width:min(100%,${Math.round(shot.width)}px)" src="data:image/png;base64,${shot.image.toString('base64')}"></div>`;
    await page.setContent(`<!doctype html><style>
        body{margin:0;padding:24px;font:14px/1.4 system-ui;background:${mode === 'dark' ? '#050507' : '#c9c9cf'};color:${mode === 'dark' ? '#ddd' : '#222'}}
        .row{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:start;margin-block-end:28px} h2{grid-column:1/-1;margin:0;font-size:14px} img{display:block} .note{color:#c33;margin:0}
    </style><div class="row"><h2>before</h2></div>${rows.map(([scene, a, b]) => `<div class="row"><h2>${scene.id} · ${scene.w}px</h2>${figure(a)}${figure(b)}</div>`).join('')}`);
    const file = path.join(out, `${group}-${mode}${theme ? `-${theme}` : ''}.png`);
    await page.screenshot({ path: file, fullPage: true });
    await page.close();
    return file;
}

const [left, right] = [await serve(before), await serve(after)];
const report = {};
const jobs = groups.flatMap((group) => ['light', 'dark'].flatMap((mode) => (GROUPS[group] ?? (() => { throw new Error(`no group "${group}": ${Object.keys(GROUPS).join(', ')}`); })()).map((scene) => ({ group, mode, scene }))));
const done = new Map();
const queue = [...jobs];
await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
        const empty = (error) => ({ image: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), width: 1, note: String(error.message).split('\n')[0], measures: null });
        done.set(job, [await shoot(left, job.scene, job.mode).catch(empty), await shoot(right, job.scene, job.mode).catch(empty)]);
    }
}));
for (const group of groups) {
    for (const mode of ['light', 'dark']) {
        const rows = jobs.filter((job) => job.group === group && job.mode === mode).map((job) => [job.scene, ...done.get(job)]);
        console.log(await compose(group, mode, rows));
        for (const [scene, a, b] of rows) for (const [side, shot] of [['before', a], ['after', b]]) if (shot.note) console.log(`  ${scene.id} (${side}): ${shot.note}`);
        const sum = (side) => rows.filter(([scene]) => scene.w >= 700).reduce((all, row) => {
            for (const [name, values] of Object.entries(row[side].measures ?? {})) for (const [value, times] of Object.entries(values)) (all[name] ??= {})[value] = (all[name][value] ?? 0) + times;
            return all;
        }, {});
        report[`${group}-${mode}`] = { before: sum(1), after: sum(2) };
    }
}
await browser.close();
for (const server of servers) server.close();
writeFileSync(path.join(out, `measures${theme ? `-${theme}` : ''}.json`), `${JSON.stringify(report, null, 2)}\n`);
for (const [name, { before: a, after: b }] of Object.entries(report)) console.log(name.padEnd(20), Object.keys(b).map((key) => `${key} ${Object.keys(a[key] ?? {}).length} → ${Object.keys(b[key]).length}`).join(' · '));
