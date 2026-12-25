/**
 * The board of `guides/kits`: one question of the chat, answered, drawn by each library. Tabs, a choice taken and the
 * button that sends it: what a library is known by, in one picture.
 *
 *   public/kits/<kit>-<theme>.webp
 *
 * Run it after a kit changes, against a server of the site or of `public/` alone, once the frames are built
 * (`build-home-kits.mjs`), and commit the pictures:
 *
 *   node apps/docs/scripts/shoot-kits.mjs [base-url] [kit …]     (default http://localhost:4321, all)
 */
// The functions given to `evaluate` and `waitForFunction` run in the page.
/* global document */
import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { chromium } from './lib/shoot.mjs';

const at = (path) => join(dirname(fileURLToPath(import.meta.url)), '..', path);
const args = process.argv.slice(2), OUT = at('public/kits');
const BASE = (args.find((arg) => arg.startsWith('http')) ?? 'http://localhost:4321').replace(/\/$/, '');
const asked = args.filter((arg) => !arg.startsWith('http'));
// Every frame there is, but aparté's own look.
const kits = readdirSync(at('public/preview/home')).filter((kit) => kit !== 'aparte' && (asked.length === 0 || asked.includes(kit)));
/** What is kept of the frame, its end: the question whole in every library, and what is around it. */
const FRAME = { width: 400, height: 640 }, KEPT = 336;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(), failed = [];

async function shoot(kit, theme) {
    const context = await browser.newContext({ viewport: FRAME, deviceScaleFactor: 2, colorScheme: theme, locale: 'en-GB', reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    await page.goto(`${BASE}/preview/home/${kit}/index.html?state=ask&theme=${theme}`);
    await page.waitForFunction(() => document.documentElement.dataset.step === 'stop');
    const panel = page.locator('.aparte-elic-panel'), tab = (name) => panel.getByRole('tab', { name });
    const slow = panel.getByRole('radio').first();
    // A question takes no click for a moment, so that one meant for what was there before answers nothing.
    for (let i = 0; i < 20 && !(await slow.isChecked()); i++) { await slow.click({ force: true }); await page.waitForTimeout(150); }
    await tab(/days/i).click();
    await panel.getByText('Friday').click();
    await panel.getByText('Saturday').click();
    await tab(/pace/i).click();
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(700);
    if (!(await slow.isChecked())) throw new Error('nothing is chosen');
    const over = FRAME.height - KEPT - (await panel.boundingBox()).y;
    if (over > 0) throw new Error(`the question is cut, ${Math.round(over)}px of it`);
    const png = await page.screenshot({ clip: { x: 0, y: FRAME.height - KEPT, width: FRAME.width, height: KEPT } });
    await sharp(png).resize({ width: 560 }).webp({ quality: 80, effort: 6 }).toFile(join(OUT, `${kit}-${theme}.webp`));
    await context.close();
}
const queue = kits.flatMap((kit) => ['light', 'dark'].map((theme) => [kit, theme])), all = queue.length;
await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
        try { await shoot(...next); } catch (error) { failed.push(`${next.join(' ')}: ${String(error).split('\n')[0]}`); }
    }
}));
await browser.close();
console.log(`[shoot-kits] ${all - failed.length} pictures → apps/docs/public/kits/`);
if (failed.length > 0) { console.error(failed.join('\n')); process.exit(1); }
