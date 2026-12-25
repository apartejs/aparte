/**
 * The home page's pictures, taken from real apps: the chats of its first screen that do not live, the controls a kit
 * redraws, and the templates. Each in light and in dark, at twice the pixels, as WebP.
 *
 *   public/home/hero-<kit>-<step>-<theme>.webp    the conversation, at its four moments
 *   public/home/role-<role>-<kit>-<theme>.webp    a menu, a dialog, a picker, a form
 *   public/home/app-<template>-<theme>.webp       a template, once its first run is over
 *   public/skins/skins.webp                       the assistant template in each skin (`sheet-skins`)
 *
 * Run it against the built site, or a docs server that serves the kits' apps (`build-home-kits.mjs` first), after the look of the
 * chat or one of the kits changes, and commit the pictures:
 *
 *   node apps/docs/scripts/shoot-home.mjs [base-url] [hero|role|app|sheet …]     (default http://localhost:4321, all)
 */
// The functions given to `addInitScript` and `waitForFunction` run in the page.
/* global addEventListener, document */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { chromium, SHOT_AT } from './lib/shoot.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/home');
const args = process.argv.slice(2);
const BASE = (args.find((arg) => arg.startsWith('http')) ?? 'http://localhost:4321').replace(/\/$/, '');
const ONLY = args.filter((arg) => !arg.startsWith('http'));
const wants = (what) => ONLY.length === 0 || ONLY.some((one) => what.startsWith(one));

const KITS = ['shadcn', 'aparte', 'material', 'tailwind', 'bootstrap', 'daisyui', 'mui', 'antd', 'mantine', 'vuetify'];
const THEMES = ['light', 'dark'];
const TEMPLATES = ['travel-concierge', 'shopping-assistant', 'agent-workshop', 'assistant'];
/** How much of the page is in the picture of a control: all eleven wide for eight high, so a larger control is drawn smaller. */
const CHIP = { menu: 440, dialog: 660, select: 440, ask: 572 };

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const failed = [];

async function open(url, theme, viewport) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: theme, locale: 'en-GB', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' });
    await context.route(/analytics\./, (route) => route.abort());
    const page = await context.newPage();
    // The café is open, whenever the pictures are taken.
    await page.clock.setFixedTime(SHOT_AT);
    // `astro dev` lays its own bar over every page.
    // A page of the site opens in light whatever the machine says: the choice is the reader's, kept here.
    await page.addInitScript((choice) => globalThis.localStorage.setItem('starlight-theme', choice), theme);
    await page.addInitScript(() => { addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: 'astro-dev-toolbar { display: none !important; }' }))); });
    await page.goto(BASE + url, { waitUntil: 'load' });
    return page;
}
async function save(page, name, clip) {
    const png = await page.screenshot(clip ? { clip } : {});
    // Asked after the picture: a dev server that rebuilds reloads the page, and eight pictures of its error were once kept.
    if (!(await page.locator('.scene, aparte-chat, [data-aparte-chat]').count())) throw new Error('the page was no longer the chat');
    // A control is shown at 440 pixels at most, whatever it was drawn in.
    await sharp(png).resize(clip ? { width: 880 } : {}).webp({ quality: 82, effort: 5 }).toFile(join(OUT, `${name}.webp`));
    await page.context().close();
}
const scene = (kit, state, theme) => `/preview/home/${kit}/${kit === 'aparte' ? '' : 'index.html'}?state=${state}&theme=${theme}`;
const stopped = (page) => page.waitForFunction(() => document.documentElement.dataset.step === 'stop', null, { timeout: 30_000 });

/** What is in the picture of a control: the frame's part that holds it, never past its edges. */
async function around(page, target, width) {
    const box = await target.boundingBox(), size = page.viewportSize(), height = width * 8 / 11;
    const between = (value, high) => Math.max(0, Math.min(value, high));
    return { width, height, x: between(box.x + box.width / 2 - width / 2, size.width - width), y: between(box.y + box.height / 2 - height / 2, size.height - height) };
}
const MENU = '[role="menu"]:visible';
const DIALOG = '[role="alertdialog"]:visible, [role="dialog"]:visible, dialog[open]';
const ROLES = {
    async menu(page) {
        await page.locator('aparte-conversation-list button[aria-haspopup]').first().click();
        const menu = page.locator(MENU).first();
        await menu.waitFor();
        return menu;
    },
    async dialog(page) {
        await (await ROLES.menu(page)).getByRole('menuitem', { name: 'Delete' }).click();
        const dialog = page.locator(DIALOG).first();
        await dialog.waitFor();
        return dialog;
    },
    async select(page) {
        const bar = page.locator('aparte-model-selector'), native = bar.locator('select');
        // The machine draws the list of a native one, over the page: its picture is the field, closed.
        if (await native.count()) return native;
        await bar.locator(await bar.locator('.v-field').count() ? '.v-field' : 'button, [role="combobox"]').first().click();
        const list = page.locator('[role="listbox"]:visible').first();
        await list.waitFor();
        return list;
    },
    ask: async (page) => page.locator('.aparte-elic-panel'),
};
const STATE = { menu: 'list', dialog: 'list', select: 'empty', ask: 'ask' };

/** The docs' first page: one question in three skins, side by side, half of what a phone shows of each. */
const STRIP = { width: 342, height: 504 };
async function skins(name) {
    const strips = [];
    for (const [skin, theme] of [['pebble', 'light'], ['neon', 'dark'], ['retro-95', 'light']]) {
        const page = await open(`/preview/skins/?skin=${skin}&theme=${theme}&state=approval`, theme, { width: 360, height: 590 });
        await stopped(page);
        await page.waitForTimeout(400);
        const png = await page.screenshot({ clip: { x: 0, y: 590 - 360 * STRIP.height / STRIP.width, width: 360, height: 360 * STRIP.height / STRIP.width } });
        strips.push(await sharp(png).resize(STRIP).toBuffer());
        await page.context().close();
    }
    await sharp({ create: { width: STRIP.width * strips.length, height: STRIP.height, channels: 3, background: '#fff' } })
        .composite(strips.map((input, i) => ({ input, left: i * STRIP.width, top: 0 }))).webp({ quality: 82, effort: 5 }).toFile(join(OUT, `${name}.webp`));
}

/** The page of the skins: the assistant template in each of them, a menu open, two by two. The kit has to be built. */
const SHEET = { width: 752, height: 376, gap: 16, looks: [['quiet'], ['pebble'], ['review'], ['contrast'], ['bubbles'], ['terminal', 'dark'], ['glass'], ['brutal'], ['retro-95'], ['neon', 'dark'], ['cyberpunk', 'dark'], ['retro-95', 'dark', 'dracula']] };
async function sheet() {
    const kit = (file) => readFileSync(join(OUT, `../../../../packages/plugins/kit/dist/${file}.css`), 'utf8');
    const corners = Buffer.from(`<svg width="${SHEET.width}" height="${SHEET.height}"><rect width="100%" height="100%" rx="10"/></svg>`);
    const input = await Promise.all(SHEET.looks.map(async ([skin, theme = 'light', palette], i) => {
        const page = await open('/templates/assistant/', theme, { width: 1090, height: 584 });
        await page.waitForTimeout(2200);
        await page.addStyleTag({ content: `${kit(`skins/${skin}`)}${palette ? kit(`palettes/${palette}`) : ''}` });
        await page.evaluate(([skin, theme, palette]) => Object.assign(document.documentElement.dataset, { aparteSkin: skin, aparteTheme: theme, ...(palette ? { apartePalette: palette } : {}) }), [skin, theme, palette]);
        // To the first question, by the wheel: the chat holds the end of the thread until a person scrolls.
        await page.mouse.move(700, 300);
        const thread = page.locator('aparte-chat .aparte-viewport-container');
        for (let i = 0; i < 20 && (await thread.evaluate((el) => el.scrollTop)) > 0; i++) { await page.mouse.wheel(0, -400); await page.waitForTimeout(80); }
        const item = page.locator('.aparte-conv-item').nth(1);
        await item.hover();
        await item.locator('.aparte-conv-item__more').click();
        await page.waitForTimeout(500);
        // Under the bar of the templates.
        const { y } = await page.locator('.aparte-app-shell').first().boundingBox();
        const png = await page.screenshot({ clip: { x: 0, y, width: 1090, height: 545 } });
        await page.context().close();
        return { input: await sharp(png).resize(SHEET.width, SHEET.height).composite([{ input: corners, blend: 'dest-in' }]).png().toBuffer(), left: (i % 2) * (SHEET.width + SHEET.gap), top: Math.floor(i / 2) * (SHEET.height + SHEET.gap) };
    }));
    const rows = Math.ceil(input.length / 2);
    await sharp({ create: { width: 2 * SHEET.width + SHEET.gap, height: rows * SHEET.height + (rows - 1) * SHEET.gap, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite(input).webp({ quality: 82, effort: 5 }).toFile(join(OUT, '../skins/skins.webp'));
}

const work = [['door-skins', skins], ['sheet-skins', sheet]];
for (const theme of THEMES) {
    for (const kit of KITS) {
        for (const step of ['empty', 'weather', 'approval', 'done']) work.push([`hero-${kit}-${step}-${theme}`, async (name) => {
            const page = await open(scene(kit, step, theme), theme, { width: 416, height: 590 });
            await stopped(page);
            await page.waitForTimeout(400);
            await save(page, name);
        }]);
        for (const role of Object.keys(ROLES)) work.push([`role-${role}-${kit}-${theme}`, async (name) => {
            const page = await open(scene(kit, STATE[role], theme), theme, { width: CHIP[role], height: role === 'select' ? 400 : CHIP[role] * 8 / 11 });
            await stopped(page);
            const target = await ROLES[role](page);
            await page.mouse.move(0, 0);
            await page.waitForTimeout(500);
            await save(page, name, await around(page, target, CHIP[role]));
        }]);
    }
    for (const slug of TEMPLATES) work.push([`app-${slug}-${theme}`, async (name) => {
        const page = await open(`/templates/${slug}/?thumb`, theme, { width: 1280, height: 800 });
        await page.waitForTimeout(3500);
        await save(page, name);
    }]);
}
const queue = work.filter(([name]) => wants(name));
await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
        const [name, shoot] = next;
        try { await shoot(name); } catch (error) { failed.push(`${name}: ${String(error).split('\n')[0]}`); }
    }
}));
await browser.close();
console.log(`[shoot-home] ${work.filter(([name]) => wants(name)).length - failed.length} pictures → apps/docs/public/home/`);
if (failed.length > 0) { console.error(failed.join('\n')); process.exit(1); }
