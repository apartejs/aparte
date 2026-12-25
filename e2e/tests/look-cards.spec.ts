/**
 * The cards of `@aparte/plugin-cards` in the chat's look: one grid and one line for their glyphs,
 * what is under a carousel lines up with it, a label on a photo is read, and nothing plays twice.
 *
 * Runs on `vanilla-dist`, for the sheets as they are published; it draws its own pages.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { cardsInPage } from '../tools/scenes.mjs';

// Read when a test runs: the list of the tests is asked for where nothing is built.
let whole = '';
test.beforeAll(() => { whole = readFileSync(fileURLToPath(new URL('../../packages/plugins/kit/dist/index.css', import.meta.url)), 'utf8'); });
let js = '';
test.beforeAll(async () => { js = await cardsInPage(['place', 'product', 'order', 'stats']); });
test.use({ viewport: { width: 1000, height: 900 } });

const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#777"/></svg>')}`;
/** A chat of messages, each with one card, in its own page. */
const talk = async (page: Page, setup: string, cards: object[], theme = 'light'): Promise<void> => {
    await page.setContent(`<!doctype html><html data-aparte-theme="${theme}"><style>${whole}</style><body style="margin:0;background:var(--aparte-bg)"><div style="height:860px"><aparte-chat></aparte-chat></div></body></html>`);
    await page.addScriptTag({ content: js });
    await page.evaluate(async ({ setup, cards }) => {
        new Function('cards', setup)((window as unknown as { cards: object }).cards);
        const view = document.querySelector('aparte-chat-viewport') as unknown as { appendMessage(message: object): void };
        cards.forEach((segment, i) => view.appendMessage({ id: `m${i}`, role: 'assistant', content: '', segments: [{ id: `s${i}`, type: 'card', ...segment }] }));
        await new Promise((done) => setTimeout(done, 200));
    }, { setup, cards });
    await expect(page.locator('.aparte-rich-card').first()).toBeVisible();
};
const PLACES = ['Casa Rosa', 'Mercado', 'Miradouro', 'Livraria'].map((name) => ({ name, kind: 'cafe', rating: 4.5, address: 'Porto' }));

test('the actions under a carousel line up with its tiles', async ({ page }) => {
    await talk(page, "cards.place.setupPlaceCard({ actions: () => [{ label: 'Save to my trip', id: 'save', primary: true }] })", [{ card: 'place', data: { places: PLACES } }]);
    const read = await page.evaluate(() => {
        const at = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return { tile: at('.aparte-rich-card__slide > *'), track: at('.aparte-rich-card__track'), action: at('.aparte-rich-card__actions .aparte-btn'), card: at('.aparte-rich-card') };
    });
    expect(Math.abs(read.action.left - read.tile.left), 'they start on one edge').toBeLessThanOrEqual(1);
    expect(read.action.right).toBeLessThanOrEqual(read.track.right + 1);
    expect(read.action.top).toBeGreaterThanOrEqual(read.tile.bottom);
    expect(read.action.bottom, 'inside the card').toBeLessThanOrEqual(read.card.bottom + 0.5);
});

for (const theme of ['light', 'dark']) {
    test(`a label on a photo reads at 4.5, ${theme}`, async ({ page }) => {
        await talk(page, 'cards.product.setupProductCard()', [{ card: 'product', data: { products: [1, 2, 3].map((n) => ({ title: `Lamp ${n}`, price: 40, originalPrice: 60, currency: 'EUR', image: PHOTO, badge: 'New' })) } }], theme);
        const labels = await page.evaluate(() => {
            const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
            const light = (color: string): number => {
                paint.clearRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1);
                const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
                if (a !== 255) return NaN;
                return [r!, g!, b!].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
            };
            return [...document.querySelectorAll('.aparte-product__flags .aparte-badge')].map((el) => {
                const css = getComputedStyle(el), ink = light(css.color), ground = light(css.backgroundColor);
                return (Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05);
            });
        });
        expect(labels.length).toBeGreaterThan(0);
        for (const contrast of labels) expect(contrast).toBeGreaterThanOrEqual(4.5);
    });
}

test('a card from an earlier turn does not play again', async ({ page }) => {
    const order = { card: 'order', variant: 'confirmation', data: { kind: 'order', reference: 'A-1', status: 'confirmed', items: [{ title: 'Lamp', quantity: 1, price: 40 }], total: 40, currency: 'EUR' } };
    await talk(page, 'cards.order.setupOrderCard()', [order, order]);
    const plays = await page.evaluate(() => [...document.querySelectorAll('aparte-chat-bubble')].map((bubble) => [...bubble.querySelectorAll('[class^="aparte-order__seal-"]')].map((el) => getComputedStyle(el).animationName)));
    expect(plays).toHaveLength(2);
    expect(plays[0]!.length).toBeGreaterThan(0);
    for (const name of plays[0]!) expect(name, 'the first of the two').toBe('none');
    expect(plays[1]!.some((name) => name !== 'none'), 'the last one plays').toBe(true);
});

test('every glyph of a card is drawn with core\'s line', async ({ page }) => {
    await talk(page, 'cards.stats.setupStatsCard()', [{ card: 'stats', data: { stats: ['money', 'users', 'cart', 'chart', 'clock', 'star'].map((icon) => ({ label: icon, value: 12, icon })) } }]);
    const lines = await page.evaluate(() => [...document.querySelectorAll('.aparte-stats__icon svg')].map((el) => `${getComputedStyle(el).strokeWidth} ${getComputedStyle(el.firstElementChild!).vectorEffect}`));
    expect(lines).toHaveLength(6);
    expect(new Set(lines)).toEqual(new Set(['1.5px non-scaling-stroke']));
});
