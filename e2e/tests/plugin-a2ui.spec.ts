/**
 * An interface the model composes, in A2UI: `@aparte/plugin-a2ui` on the scripted model, drawn by
 * the example site's own render (`apps/examples/_shared/a2ui-booking.ts`).
 *
 * What a person sees: the reply holds a booking card, not code — the place, two fields, a button.
 * What they type goes into the surface's data model, and the button sends it as their next
 * message, which the model answers. On vanilla and on React: the reply is drawn by core in one
 * and mirrored by the framework in the other.
 */
import { test, expect } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';

const PROMPT = 'Book a table for dinner.';

test('a form the model composed is drawn, filled in, and sent back', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/?scenario');
    await chat.send(PROMPT);

    const surface = chat.lastReply.locator('aparte-a2ui-surface');
    await expect(surface.locator('.aparte-card')).toBeVisible();
    await expect(surface).toContainText('Le Petit Zinc, 8 pm');
    // Drawn, not shown as code: no code card around it, and its source kept hidden (core keeps
    // it beside the drawing, for copy and for the model).
    await expect(chat.lastReply.locator('.aparte-code-header')).toBeHidden();
    await expect(chat.lastReply.locator('code:visible')).toHaveCount(0);

    await surface.getByLabel('Name').fill('Jane');
    await surface.getByRole('button', { name: 'Book' }).click();

    await expect(chat.bubbles('user').last()).toContainText('Book the table: name Jane, guests 2');
    await expect(chat.lastReply).toContainText('Booked: your table is waiting at 8 pm.');
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});
