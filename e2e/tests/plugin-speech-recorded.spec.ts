/**
 * Dictation by an engine of the app's, on a real `MediaRecorder` and a real stream: Chromium's
 * fake microphone, which beeps. The vanilla example's `?speech=recorded` answers with what it
 * was given. In a file of its own because the fake microphone is a launch option.
 */
import { test, expect, type Page } from '@playwright/test';

test.use({
    launchOptions: [async ({ browserName }, use) => {
        // The other browsers refuse to launch on a flag they do not know.
        await use(browserName === 'chromium' ? { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } : {});
    }, { scope: 'worker' }],
});

const mic = (page: Page) => page.locator('aparte-dictation');
const value = (page: Page): Promise<string> => page.locator('aparte-composer').evaluate((el) => (el as unknown as { value: string }).value);

test('the recording is real, and its text lands in the field', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium has a fake microphone');
    await page.goto('/?scenario&speech=recorded');
    await page.getByRole('button', { name: 'Dictate' }).click();
    await expect(mic(page)).toHaveAttribute('data-state', 'listening');
    // The browser's fake microphone beeps once a second: the bars follow it.
    await expect(page.locator('.aparte-dictation-bars')).toBeVisible();
    await expect(mic(page)).toHaveAttribute('data-level', '');
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Stop dictation' }).click();
    await expect(mic(page)).toHaveAttribute('data-state', 'transcribing');
    await expect(mic(page)).toHaveAttribute('data-state', 'idle');
    expect(await value(page)).toMatch(/^\[\d+ KB of audio\/(webm|mp4), [\w-]+\]$/);
});

test('writing on while the text is on its way: it lands where it was started, and the caret stays', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium has a fake microphone');
    await page.goto('/?scenario&speech=recorded');
    const field = page.getByRole('textbox', { name: 'Ask ChatClone' });
    await field.pressSequentially('Dear');
    await page.getByRole('button', { name: 'Dictate' }).click();
    await expect(mic(page)).toHaveAttribute('data-state', 'listening');
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Stop dictation' }).click();
    await expect(field, 'the button left the field its focus').toBeFocused();
    await page.keyboard.type(' typed');
    await expect(mic(page)).toHaveAttribute('data-state', 'idle');
    await page.keyboard.type(' on');
    expect(await value(page)).toMatch(/^Dear \[\d+ KB of audio\/(webm|mp4), [\w-]+\] typed on$/);
});
