/**
 * Dictation in a real field: `@aparte/plugin-speech` in the vanilla example, just before Send.
 *
 * What jsdom cannot show: that the words go in a field the browser edits, that the caret and the
 * focus stay the person's, and that typing after a dictation is typing. No browser recognises
 * speech in a test, so the recogniser is scripted; `plugin-speech-recorded.spec.ts` runs the
 * other engine on a real recorder.
 */
import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';
import { gatedViolations } from '../helpers/axe.js';
import { fails, says, scriptRecogniser } from '../helpers/recogniser.js';

const field = (page: Page) => page.getByRole('textbox', { name: 'Ask ChatClone' });
const mic = (page: Page) => page.locator('aparte-dictation');
const value = (page: Page): Promise<string> => page.locator('aparte-composer').evaluate((el) => (el as unknown as { value: string }).value);

test.describe('with the browser’s speech recognition', () => {
    test.beforeEach(async ({ page }) => {
        await scriptRecogniser(page);
        await page.goto('/?scenario');
    });

    test('the words go in the field as they are said, and wait there for the person', async ({ page }) => {
        const errors = collectPageErrors(page);
        await field(page).fill('Reply to Claire:');
        await page.getByRole('button', { name: 'Dictate' }).click();
        await expect(mic(page)).toHaveAttribute('data-state', 'listening');
        await says(page, ['we can meet', true], [' on Thurs', false]);
        await expect(field(page)).toHaveText('Reply to Claire: we can meet on Thurs');
        const [sure, maybe] = await page.evaluate(() => {
            const provisional = document.querySelector('.aparte-dictation-provisional')!;
            return [getComputedStyle(provisional.parentElement!).color, getComputedStyle(provisional).color];
        });
        expect(maybe, 'a word that may still change is drawn apart').not.toBe(sure);
        expect(await gatedViolations(page)).toEqual([]);

        await says(page, ['we can meet', true], [' on Thursday.', true]);
        await page.getByRole('button', { name: 'Stop dictation' }).click();
        await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        expect(await value(page)).toBe('Reply to Claire: we can meet on Thursday.');
        await expect(field(page).locator('span')).toHaveCount(0);
        await expect(page.locator('aparte-chat-bubble')).toHaveCount(0);

        await page.getByRole('button', { name: 'Send' }).click();
        await expect(page.locator('aparte-chat-bubble[data-role="user"]')).toContainText('we can meet on Thursday.');
        expect(await value(page)).toBe('');
        expect(errors, errors.join('\n')).toEqual([]);
    });

    test('in the middle of a sentence, then typing goes on after the words', async ({ page }) => {
        await field(page).pressSequentially('see you at the office');
        for (let i = 0; i < ' at the office'.length; i++) await page.keyboard.press('ArrowLeft');
        await page.getByRole('button', { name: 'Dictate' }).click();
        await expect(field(page), 'the button leaves the field its focus').toBeFocused();
        await says(page, ['on Thursday', true]);
        await page.getByRole('button', { name: 'Stop dictation' }).click();
        await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        await page.keyboard.type(' morning');
        expect(await value(page)).toBe('see you on Thursday morning at the office');
    });

    test('three sentences said one after the other keep their order, the field never focused', async ({ page }) => {
        // As on a phone: the example puts the caret in the field as it opens.
        await field(page).blur();
        for (const sentence of ['One.', 'Two.', 'Three.']) {
            await page.getByRole('button', { name: 'Dictate' }).click();
            await expect(mic(page)).toHaveAttribute('data-state', 'listening');
            await says(page, [sentence, true]);
            await page.getByRole('button', { name: 'Stop dictation' }).click();
            await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        }
        expect(await value(page)).toBe('One. Two. Three.');
        await expect(field(page)).not.toBeFocused();
    });

    test('typing ends the dictation, and a late word does not rewrite what was typed', async ({ page }) => {
        await field(page).click();
        await page.getByRole('button', { name: 'Dictate' }).click();
        await says(page, ['see you', false]);
        await page.keyboard.type(' soon');
        await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        await says(page, ['see you tomorrow', true]);
        expect(await value(page)).toBe('see you soon');
    });

    test('in a chat that lives in a shadow root, typing goes on after the words too', async ({ page, browserName }) => {
        test.skip(browserName === 'webkit', 'Safari says where the caret of a shadow root is by getComposedRanges alone, which nothing here reads: the words go at the end');
        await page.evaluate(() => {
            const host = document.createElement('div');
            document.body.replaceChildren(host);
            const root = host.attachShadow({ mode: 'open' });
            root.innerHTML = `<aparte-chat><aparte-chat-viewport></aparte-chat-viewport><aparte-composer><div class="aparte-composer-shell"><div class="aparte-composer-row">
                <aparte-composer-input placeholder="Ask ChatClone"></aparte-composer-input><aparte-dictation></aparte-dictation></div></div></aparte-composer></aparte-chat>`;
            // Core's sheets, which the guide says to put in a shadow root of one's own.
            for (const sheet of document.querySelectorAll('style, link[rel="stylesheet"]')) root.append(sheet.cloneNode(true));
        });
        const editor = page.locator('.aparte-ci-editor');
        await editor.click();
        await page.keyboard.type('Hello at the office');
        for (let i = 0; i < ' at the office'.length; i++) await page.keyboard.press('ArrowLeft');
        await page.getByRole('button', { name: 'Dictate' }).click();
        await says(page, ['how are', false]);
        await says(page, ['how are you', true]);
        await page.getByRole('button', { name: 'Stop dictation' }).click();
        await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        await page.keyboard.type('?');
        expect(await value(page)).toBe('Hello how are you? at the office');
    });

    test('a line break in the middle of a sentence, the words still on screen, is where the person put it', async ({ page }) => {
        await field(page).pressSequentially('see you at the office');
        for (let i = 0; i < ' at the office'.length; i++) await page.keyboard.press('ArrowLeft');
        await page.getByRole('button', { name: 'Dictate' }).click();
        await says(page, ['on Thursday', true]);
        await page.keyboard.press('Shift+Enter');
        await page.keyboard.type('new');
        expect(await value(page)).toBe('see you on Thursday\nnew at the office');
    });

    test('Undo after a dictation does not damage what was typed', async ({ page }) => {
        await field(page).pressSequentially('typed');
        await page.getByRole('button', { name: 'Dictate' }).click();
        await says(page, ['spoken', true]);
        await page.getByRole('button', { name: 'Stop dictation' }).click();
        await expect(mic(page)).toHaveAttribute('data-state', 'idle');
        expect(await value(page)).toBe('typed spoken');
        await page.keyboard.press('ControlOrMeta+z');
        // Undo knows the typing and not the dictation: it may take back typed letters, and nothing else.
        expect(await value(page)).toMatch(/^t?y?p?e?d? ?spoken$|^typed spoken$/);
        await page.keyboard.type('x');
        expect(await value(page)).toContain('x');
        expect(await value(page)).toContain('spoken');
    });

    test('a refusal is said, and the button is there for another try', async ({ page }) => {
        await page.getByRole('button', { name: 'Dictate' }).click();
        await fails(page, 'not-allowed');
        await expect(page.locator('.aparte-alert')).toContainText('Dictation was refused.');
        await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
    });

    test('a browser with no service behind it loses the button', async ({ page }) => {
        for (const sentence of ['could not reach its service', 'This browser cannot do dictation.']) {
            await page.getByRole('button', { name: 'Dictate' }).click();
            await expect(mic(page)).toHaveAttribute('data-state', 'listening');
            await fails(page, 'network');
            await expect(page.locator('.aparte-alert', { hasText: sentence })).toBeVisible();
        }
        await expect(mic(page).getByRole('button')).toHaveCount(0);
    });
});
