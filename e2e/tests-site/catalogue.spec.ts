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

test('each tile of the catalogue shows its component, and none is empty or a speck', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('/components/');
    const tiles = page.locator('.catalogue-tile__frame'), poor: string[] = [];
    expect(await tiles.count()).toBeGreaterThan(60);
    for (let at = 0; at < await tiles.count(); at += 1) {
        const tile = tiles.nth(at);
        await tile.scrollIntoViewIfNeeded();
        let wide = 0, high = 0;
        await expect.poll(async () => { [wide, high] = await drawn(page, await tile.screenshot()); return Math.max(wide, high); }, { timeout: 10_000 }).toBeGreaterThan(0.28).catch(() => undefined);
        if (Math.max(wide, high) <= 0.28) poor.push(`${await tile.locator('..').locator('a').innerText()}: ${wide.toFixed(2)} by ${high.toFixed(2)}`);
    }
    expect(poor).toEqual([]);
});

test('the pictures fit a phone, and nothing goes past the side', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/components/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
