import { test, expect } from '@playwright/test';
import { ChatPage } from '../helpers/chat.js';

/**
 * Core alone, from its published files: no kit, and the browser's own controls in the chat's colours.
 * It is what an app has before it gives a kit, and the ground every kit is drawn over.
 */

const KIT_CLASS = /(^|\s)aparte-(btn|field|menu|dialog|checkbox|radio|kbd|tabs|select)(?![a-z])/;

test('a chat with no kit is written to, copied from and answered, and wears no class of ours', async ({ page, context, browserName }) => {
    // Without a window, Chromium asks before a page writes in the clipboard; the others do not.
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const warned: string[] = [];
    page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') warned.push(m.text()); });
    await page.goto('/no-kit.html');
    const chat = new ChatPage(page);
    await expect(page.locator('aparte-chat')).toBeVisible();
    await chat.send('Good morning', { gated: false });
    const reply = page.locator('aparte-chat-bubble[data-role="assistant"]').first();
    await expect(reply).toContainText('human-in-the-loop tool approval');

    const copy = reply.getByRole('button', { name: 'Copy' });
    await copy.click();
    await expect(reply.getByRole('button', { name: 'Copied' })).toBeVisible();

    await chat.send('delete it', { gated: false });
    const allow = page.getByRole('button', { name: 'Allow', exact: true });
    await expect(allow).toBeVisible();
    // A button of the browser with no rule of ours is 21 px high, its word against its border.
    expect((await allow.boundingBox())!.height).toBeGreaterThanOrEqual(28);
    await allow.click();
    await expect(page.getByText('the file would be deleted here')).toBeVisible();

    const worn = await page.locator('aparte-chat [class]').evaluateAll((all, kit) => all.map((el) => el.getAttribute('class')!).filter((c) => new RegExp(kit).test(c)), KIT_CLASS.source);
    expect(worn).toEqual([]);
    await expect.poll(() => page.evaluate(() => performance.now())).toBeGreaterThan(2500);
    expect(warned, 'none is wanted, and it was said').toEqual([]);
});

test('a page that chose nothing is told once what to write', async ({ page }) => {
    const warned: string[] = [];
    page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
    await page.goto('/no-kit.html?unsaid');
    await expect.poll(() => warned.filter((text) => text.includes('setupAparteKit()'))).toHaveLength(1);
    await expect(page.locator('aparte-composer')).toBeVisible();
});
