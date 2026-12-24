/**
 * The one stylesheet of `@aparte/kit`: the kit's rules, then core's.
 *
 * An app may still load core's sheet beside it, before or after (a tutorial of the 1.x, a widget on
 * the same page): the chat must look the same, whatever the order. It holds because core's rules
 * are in the kit's file already, after the kit's, so a tie between the two always has a rule of
 * core's last. What would break it is a rule of core's that lost to the kit's in that file: loaded
 * again after, it would win.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own page. A tie decided
 * by order alone is what a unit test that reads the sheets cannot see.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { coreInPage, drawScene, readStyles, SCENES, setSheet, styleChanges } from '../tools/scenes.mjs';

const built = (path: string): string => readFileSync(fileURLToPath(new URL(`../../packages/${path}`, import.meta.url)), 'utf8').trimEnd();

// Read when a test runs: the list of the tests is asked for where nothing is built.
let core = '';
let whole = '';
let js = '';
test.beforeAll(async () => {
    core = built('core/dist/index.css');
    whole = built('plugins/kit/dist/index.css');
    js = await coreInPage();
});
test.use({ viewport: { width: 1000, height: 800 }, contextOptions: { reducedMotion: 'reduce' } });

for (const scene of Object.keys(SCENES)) {
    test(`${scene}: the same with core's sheet before the kit's, after it, or without`, async ({ page }) => {
        await drawScene(page, js, whole, scene);
        const alone = await readStyles(page);
        expect(alone.length, 'the scene is drawn').toBeGreaterThan(10);
        for (const [order, sheet] of [['before', `${core}\n${whole}`], ['after', `${whole}\n${core}`]] as const) {
            await setSheet(page, sheet);
            expect(styleChanges(alone, await readStyles(page)), `core's sheet ${order} the kit's`).toEqual([]);
        }
    });
}

test("with core's sheet alone, as an app with a kit of its own loads it, a conversation is one line", async ({ page }) => {
    await drawScene(page, js, core, 'shell');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.aparte-conv-item')].map((row) => {
        const box = (el: Element | null): DOMRect => el!.getBoundingClientRect();
        const [all, title, more] = [box(row), box(row.querySelector('.aparte-conv-item__select')), box(row.querySelector('[data-aparte-part="trigger"]'))];
        const middle = (r: DOMRect): number => r.top + r.height / 2;
        return { besideTheTitle: Math.abs(middle(title) - middle(more)) < 2 && more.left >= title.right - 1, within: more.right <= all.right + 0.5, width: all.width - box(row.parentElement).width };
    }));
    expect(rows).toEqual([1, 2].map(() => ({ besideTheTitle: true, within: true, width: 0 })));
    await expect(page.locator('.aparte-conv-group__label').first()).toHaveCSS('text-transform', 'uppercase');
});

test("the kit's rules alone, after core's, are another cascade: this comparison sees it", async ({ page }) => {
    // Core's palette opens its part of the file.
    const kitOnly = whole.slice(0, whole.indexOf(':where(:root),:host{--aparte-primary:'));
    expect(kitOnly).toContain('.aparte-btn{');
    await drawScene(page, js, whole, 'shell');
    const alone = await readStyles(page);
    await setSheet(page, `${core}\n${kitOnly}`);
    expect(styleChanges(alone, await readStyles(page))).not.toEqual([]);
});
