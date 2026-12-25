import { expect, test } from '@playwright/test';

/** What is drawn on a picture's own ground, as a share of its width and of its height. Its edge and its round corners are not. */
const drawn = async (page: import('@playwright/test').Page, png: Buffer) => page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), pen = canvas.getContext('2d')!;
    pen.drawImage(image, 0, 0);
    const { data: dots, width, height } = pen.getImageData(0, 0, image.width, image.height);
    const EDGE = 14, seen = new Map<number, number>();
    for (let i = 0; i < dots.length; i += 4) { const colour = (dots[i]! << 16) | (dots[i + 1]! << 8) | dots[i + 2]!; seen.set(colour, (seen.get(colour) ?? 0) + 1); }
    const ground = [...seen].reduce((most, one) => (one[1] > most[1] ? one : most))[0];
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let y = EDGE; y < height - EDGE; y += 1) for (let x = EDGE; x < width - EDGE; x += 1) {
        const i = (y * width + x) * 4;
        if (Math.abs(dots[i]! - (ground >> 16)) + Math.abs(dots[i + 1]! - ((ground >> 8) & 255)) + Math.abs(dots[i + 2]! - (ground & 255)) < 36) continue;
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
    return [Math.max(0, right - left) / width, Math.max(0, bottom - top) / height] as const;
}, png.toString('base64'));

/** A dozen tiles a test: each is a page of its own to load, and WebKit takes its time on a machine without a graphics card. */
const PARTS = [['chat', 0], ['chat', 12], ['chat', 24], ['cards', 0], ['cards', 12], ['layout', 0], ['kit', 0], ['kit', 12], ['kit', 24]] as const;
for (const [group, from] of PARTS) {
    test(`the tiles of ${group}, from ${from + 1}: each shows its component, and none is empty or a speck`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto('/components/');
        const tiles = page.locator(`.catalogue-grid[data-group="${group}"] .catalogue-tile__frame`), poor: string[] = [];
        for (const tile of (await tiles.all()).slice(from, from + 12)) {
            await tile.scrollIntoViewIfNeeded();
            let wide = 0, high = 0;
            await expect.poll(async () => { [wide, high] = await drawn(page, await tile.screenshot()); return Math.max(wide, high); }, { timeout: 10_000 }).toBeGreaterThan(0.28).catch(() => undefined);
            if (Math.max(wide, high) <= 0.28) poor.push(`${await tile.locator('..').locator('a').innerText()}: ${wide.toFixed(2)} by ${high.toFixed(2)}`);
        }
        expect(poor).toEqual([]);
    });
}

test('no tile is left out of the tests above', async ({ page }) => {
    await page.goto('/components/');
    const counts = await page.locator('.catalogue-grid').evaluateAll((grids) => grids.map((grid) => [(grid as HTMLElement).dataset['group']!, grid.children.length] as const));
    expect(counts.length).toBe(4);
    for (const [group, count] of counts) {
        const parts = PARTS.filter(([one]) => one === group).length;
        expect(count, group).toBeLessThanOrEqual(parts * 12);
        expect(count, group).toBeGreaterThan(4);
    }
});

test('the pictures fit a phone, and nothing goes past the side', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/components/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const [name, path, count] of [['components', '/components/', 4], ['templates', '/templates/', 2]] as const) {
    test(`the live tiles of ${name} load a few at a time, the ones on screen first`, async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.addInitScript(() => {
            if (top !== self) return;
            const asked: { src: string; onScreen: boolean; atOnce: number }[] = Object.assign(window, { asked: [] }).asked, going = new Set<HTMLIFrameElement>();
            document.addEventListener('load', (event) => going.delete(event.target as HTMLIFrameElement), true);
            new MutationObserver((changes) => {
                for (const { target } of changes) {
                    const frame = target as HTMLIFrameElement, box = frame.parentElement!.getBoundingClientRect();
                    going.add(frame);
                    asked.push({ src: frame.src, onScreen: box.bottom > 0 && box.top < innerHeight, atOnce: going.size });
                }
            }).observe(document, { subtree: true, attributes: true, attributeFilter: ['src'] });
        });
        await page.goto(path);
        const asked = () => page.evaluate(() => (window as unknown as { asked: { src: string; onScreen: boolean; atOnce: number }[] }).asked);
        // Only the tiles near the screen: the list stops growing well before the end of the page.
        await expect(page.locator('iframe[src] + .frame-skeleton')).toHaveCount(0, { timeout: 20_000 });
        const order = (await asked()).map((one) => one.onScreen), all = await page.locator('iframe[data-src]').count();
        expect(order.filter(Boolean).length).toBeGreaterThanOrEqual(count);
        expect(order.indexOf(false) === -1 || order.indexOf(false) >= order.filter(Boolean).length).toBe(true);
        expect(Math.max(...(await asked()).map((one) => one.atOnce))).toBeLessThanOrEqual(3);
        if (name === 'components') expect(order.length).toBeLessThan(all / 2);
        // The last one comes when it is scrolled to.
        const last = page.locator('iframe[data-src]').last();
        await last.locator('..').scrollIntoViewIfNeeded();
        await expect(last).toHaveAttribute('src', /./);
    });
}
