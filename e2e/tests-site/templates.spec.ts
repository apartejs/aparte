import { expect, test } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

/** The three templates that are somebody's product: a chat in it looks like the product, and not like aparté. */
const APPS = ['support-widget', 'travel-concierge', 'shopping-assistant'] as const;
const primary = (page: import('@playwright/test').Page) => page.evaluate(() => {
    const chat = document.querySelector('aparte-chat')!;
    return [getComputedStyle(chat).getPropertyValue('--aparte-primary').trim(), getComputedStyle(document.documentElement).getPropertyValue('--aparte-primary').trim()];
});

for (const theme of ['light', 'dark'] as const) {
    for (const app of APPS) {
        test(`${app}, ${theme}: the chat wears the app's colours, and its words are read`, async ({ page }) => {
            await page.addInitScript((kept) => localStorage.setItem('starlight-theme', kept), theme);
            await page.goto(`/templates/${app}/`);
            await page.waitForFunction(() => customElements.get('aparte-chat') && document.querySelector('aparte-chat .aparte-message, aparte-chat aparte-chat-bubble'));
            const [chat, stage] = await primary(page);
            expect(chat, 'its own accent').not.toBe(stage);
            const { violations } = await new AxeBuilder({ page }).include(`.${app}`).withRules(['color-contrast']).analyze();
            expect(violations.flatMap(({ nodes }) => nodes.map((node) => `${node.target.join(' ')}: ${node.any[0]?.message}`))).toEqual([]);
        });
    }
}
