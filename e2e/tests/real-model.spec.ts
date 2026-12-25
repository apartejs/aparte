/**
 * Un-mocked pipeline smoke — proves the REAL wiring end to end against a live
 * local model (LM Studio / Ollama on their OpenAI-compat `/v1`). No network
 * mock: the selector fetches real models, auto-selects one, and a real reply
 * streams back through provider → AparteDirectTransport → client → bubbles.
 *
 * Opt-in (kept out of the deterministic default run): set E2E_REAL_MODEL=1 with
 * a local server running and CORS enabled, e.g.
 *   E2E_REAL_MODEL=1 E2E_ONLY=react pnpm e2e --project=react
 */

import { test, expect } from '@playwright/test';
import { ChatPage } from '../helpers/chat.js';

const RUN = process.env.E2E_REAL_MODEL === '1';

test.describe('real model (local server)', () => {
    test.skip(!RUN, 'Set E2E_REAL_MODEL=1 with LM Studio/Ollama serving locally (CORS enabled).');

    test('streams a genuine reply from the auto-selected local model', async ({ page }) => {
        test.setTimeout(120_000);

        const chat = new ChatPage(page);
        await page.goto('/');

        // The selector fetched the real model list and auto-selected one → gate opens.
        await chat.send('In one short sentence, say hello and name a JavaScript framework.');

        // A real assistant reply streams in. Content is model-dependent, so we
        // measure GROWTH past the bubble's own name/timestamp chrome (a fixed
        // baseline captured once the bubble mounts) rather than a raw length that
        // could pass on chrome alone. Generous timeout: local models can be slow.
        const assistant = chat.lastReply;
        await expect(assistant).toBeVisible({ timeout: 90_000 });
        const baseline = (await assistant.textContent())?.trim().length ?? 0;
        await expect
            .poll(async () => (await assistant.textContent())?.trim().length ?? 0, { timeout: 90_000 })
            .toBeGreaterThan(baseline + 15);
    });

    test('Continue carries on a reply the server cut at its length limit', async ({ page }) => {
        test.setTimeout(180_000);

        // The first request goes out capped at a few tokens, so the SERVER stops the reply with
        // `finish_reason: 'length'`: a real cut, not a mocked one. Every later request is sent as is.
        let capped = false;
        await page.route('**/chat/completions', async (route) => {
            const body = route.request().postDataJSON() as Record<string, unknown> | null;
            if (capped || !body) return route.continue();
            capped = true;
            return route.continue({ postData: JSON.stringify({ ...body, max_tokens: 48 }) });
        });

        const chat = new ChatPage(page);
        await page.goto('/');
        await chat.send('Write five sentences about the sea. Do not think, just write.');

        const reply = chat.lastReply;
        const content = reply.locator('.aparte-message-content');
        const button = reply.locator('.aparte-finish-note [data-action="continue"] button');
        await expect(button).toBeVisible({ timeout: 90_000 });
        const before = (await content.textContent())?.trim() ?? '';

        await button.click();
        // The same bubble grows past what it held, and no second reply appears beside it.
        await expect
            .poll(async () => (await content.textContent())?.trim().length ?? 0, { timeout: 90_000 })
            .toBeGreaterThan(before.length + 15);
        await expect(chat.bubbles('assistant')).toHaveCount(1);
        expect((await content.textContent())?.trim().startsWith(before.slice(0, 20))).toBe(true);
    });
});
