/**
 * The microphone in a wrapper's `toolbar` slot: `<aparte-dictation>` drawn by React, Vue, Svelte 4,
 * Svelte 5 and Angular, each by its own means.
 *
 * What it types and what it does with the field is `plugin-speech.spec.ts`'s, on vanilla. Here,
 * what the framework adds: that the element it creates is alive, that the row lays it out where
 * the app said, and that the words survive the app rendering again under them while a reply streams.
 */
import { test, expect } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';
import { says, scriptRecogniser } from '../helpers/recogniser.js';

const LONG_REPLY = 'Give me a markdown table comparing 3 JS frameworks.';

test.beforeEach(async ({ page }) => {
    await scriptRecogniser(page);
    await page.goto('/?scenario');
});

test('it is in the toolbar, at the end of the row', async ({ page }) => {
    const toolbar = page.locator('aparte-composer-toolbar');
    const button = toolbar.getByRole('button', { name: 'Dictate' });
    await expect(button).toBeVisible();
    const row = (await toolbar.boundingBox())!;
    const box = (await button.boundingBox())!;
    expect(row.x + row.width - (box.x + box.width), 'the button ends where the row does').toBeLessThan(24);
    expect(box.width).toBe(box.height);
});

test('what is said lands in the field, is sent by the person, and a second one goes on', async ({ page }) => {
    const errors = collectPageErrors(page);
    const field = page.getByRole('textbox', { name: 'Ask ChatClone' });
    const mic = page.locator('aparte-dictation');
    await page.getByRole('button', { name: 'Dictate' }).click();
    await expect(mic).toHaveAttribute('data-state', 'listening');
    await says(page, [LONG_REPLY, true]);
    await page.getByRole('button', { name: 'Stop dictation' }).click();
    await expect(mic).toHaveAttribute('data-state', 'idle');
    await expect(field).toHaveText(LONG_REPLY);
    await expect(page.locator('aparte-chat-bubble')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('aparte-chat-bubble[data-role="user"]')).toContainText(LONG_REPLY);
    await expect(field).toHaveText('');

    // The next message is dictated while the reply is written, and the app renders with each piece.
    await page.getByRole('button', { name: 'Dictate' }).click();
    await says(page, ['and which one', false]);
    await expect(field).toHaveText('and which one');
    const reply = page.locator('aparte-chat-bubble[data-role="assistant"]').last();
    await expect(reply.locator('table')).toBeVisible();
    await says(page, ['and which one is the smallest?', true]);
    await expect(mic, 'still listening after the renders').toHaveAttribute('data-state', 'listening');
    await page.getByRole('button', { name: 'Stop dictation' }).click();
    await expect(mic).toHaveAttribute('data-state', 'idle');
    await expect(field).toHaveText('and which one is the smallest?');
    expect(errors, errors.join('\n')).toEqual([]);
});
