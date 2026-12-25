/**
 * Small things the chat drew wrong, each measured where it shows: a computed style or a
 * box, which jsdom has neither of.
 */
import { test, expect, type Page } from '@playwright/test';
import { ChatPage } from '../helpers/chat.js';

const RED = 'rgb(255, 0, 0)';

/** The page's own chat, showing `segments` as one finished reply. */
async function reply(page: Page, segments: unknown[]): Promise<void> {
    await page.goto('/');
    await page.evaluate((drawn) => {
        const viewport = document.querySelector('aparte-chat-viewport') as HTMLElement & { setMessages(list: unknown[]): void };
        viewport.setMessages([
            { id: 'u1', role: 'user', content: 'Hello', timestamp: 1 },
            { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'complete', segments: drawn },
        ]);
    }, segments);
}

test('reasoning draws no line under itself', async ({ page }) => {
    await reply(page, [
        { id: 's1', type: 'thinking', content: 'Let me see.', isStreaming: false },
        { id: 's2', type: 'text', content: 'Here it is.' },
    ]);
    await expect(page.locator('.aparte-segment-thinking')).toHaveCSS('border-bottom-width', '0px');
});

test("a conversation's menu has one weight, the open conversation's included", async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: unknown };
        list.id = 'rows';
        list.setAttribute('active-id', 'one');
                list.style.cssText = 'position:fixed;inset:16px auto auto 16px;inline-size:280px;z-index:60;background:var(--aparte-surface-1)';
        document.body.append(list);
        list.conversations = [{ id: 'one', title: 'First plan', updatedAt: Date.now() }];
    });
    const row = page.locator('#rows [data-conv-id="one"]');
    await expect(row, 'the row is the open one, drawn heavier').toHaveCSS('font-weight', '500');
    await row.hover();
    await page.locator('#rows [aria-haspopup="menu"]').click();
    await expect(page.locator('.aparte-conv-menu .aparte-menu__item').first()).toHaveCSS('font-weight', '400');
});

test('the button that takes a file off is a circle', async ({ page }) => {
    await page.goto('/');
    const chat = new ChatPage(page);
    await chat.waitUngated();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chat.attachButton.click()]);
    await chooser.setFiles({ name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes') });
    const box = await page.locator('.aparte-composer-shell .aparte-thumb__remove').boundingBox();
    expect([box!.width, box!.height]).toEqual([24, 24]);
});

test('the composer wears the focus colour set for it', async ({ page }) => {
    await page.goto('/');
    const chat = new ChatPage(page);
    await chat.waitUngated();
    await page.evaluate((red) => document.querySelector<HTMLElement>('aparte-chat')!.style.setProperty('--aparte-input-focus-border', red), RED);
    await chat.editor.click();
    await expect(page.locator('.aparte-composer-shell').first()).toHaveCSS('border-top-color', RED);
});

test('code in a block reads in the code typeface, the text inside the <code> included', async ({ page }) => {
    // The browser sets its own “monospace” on the <code> of a <pre>: Courier New on Windows,
    // whatever face the block asked for, in a code segment and in a tool's input alike.
    await reply(page, [
        { id: 's1', type: 'code', language: 'text', content: 'const a = 1;' },
        { id: 's2', type: 'text', content: 'A fence:\n\n```\nconst b = 2;\n```' },
        { id: 's3', type: 'tool_call', status: 'resolved', collapsed: false, toolCall: { id: 't1', name: 'read_file', input: { path: 'a.ts' } }, result: '{"lines":2}' },
    ]);
    const bubble = page.locator('aparte-chat-bubble[data-role="assistant"]');
    await bubble.evaluate((el) => (el as HTMLElement).style.setProperty('--aparte-code-font-family', 'Georgia'));
    const faces = await bubble.locator('pre, pre code').evaluateAll((all) => all.map((el) => getComputedStyle(el).fontFamily));
    expect(faces.length).toBeGreaterThan(3);
    expect(new Set(faces)).toEqual(new Set(['Georgia']));
});

test('a question that takes the focus from the composer draws no black frame around itself', async ({ page }) => {
    await page.goto('/');
    const chat = new ChatPage(page);
    await chat.waitUngated();
    await chat.editor.click();
    await page.keyboard.type('Actually');
    await page.evaluate(() => {
        type Config = { requestUserInput(request: unknown): Promise<unknown> };
        const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
        void config.requestUserInput({
            message: 'Where should it go?',
            schema: { type: 'enum', options: [{ value: 'a' }, { value: 'b' }] },
            target: document.querySelector('aparte-chat'),
        });
    });
    const panel = page.locator('.aparte-elic-panel');
    await expect(panel).toBeFocused();
    // Transparent, not `none`: a page in forced colours still draws it.
    await expect(panel).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
    await expect(panel).toHaveCSS('outline-style', 'solid');
});

test('a question longer than its panel scrolls by itself, and leaves its answers in sight', async ({ page }) => {
    await page.goto('/');
    const ask = (message: string) => page.evaluate((said) => {
        type Config = { requestUserInput(request: unknown): Promise<unknown> };
        const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
        void config.requestUserInput({ message: said, schema: { type: 'boolean' }, target: document.querySelector('aparte-chat') });
    }, message);
    const question = page.locator('.aparte-elic-message'), answers = page.locator('.aparte-elic-option--command');
    await ask('Read this first. '.repeat(200));
    await expect(answers).toHaveCount(2);
    for (const answer of await answers.all()) await expect(answer).toBeInViewport({ ratio: 1 });
    expect(await question.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    // WebKit scrolls from the keyboard only what can take the focus.
    await expect(question).toHaveAttribute('tabindex', '0');
    await answers.first().click();
    await ask('Go on?');
    await expect(question).toHaveText('Go on?');
    await expect(question, 'a short one is no stop on the way').not.toHaveAttribute('tabindex');
});

test('a panel an app presents itself is whole when it shows, built ahead of it or put back', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('aparte-composer')).toBeVisible();
    const found = await page.evaluate(async () => {
        const url = performance.getEntriesByType('resource').map((e) => e.name).find((name) => /\/core\/src\/index\.ts(\?|$)/.test(name))!;
        const { buildApprovalPanel } = await import(/* @vite-ignore */ url) as typeof import('@aparte/core');
        const answers: unknown[] = [];
        const panel = buildApprovalPanel('Allow it?', [{ value: 'yes', label: 'Approve' }, { value: 'no', label: 'Reject' }], () => { /* read on submit */ });
        panel.onSettle((answer) => answers.push(answer));
        const modal = document.body.appendChild(document.createElement('section'));
        /** Out of the page for a while: something else leaves it, and what was asked for out of the page is let go of. */
        const away = async (): Promise<void> => {
            const other = document.body.appendChild(document.createElement('i'));
            await new Promise((r) => { setTimeout(r, 20); });
            other.remove();
            await new Promise((r) => { setTimeout(r, 300); });
        };
        /** Drawn with the browser's next frame, which a busy WebKit gives late. */
        const drawn = async (): Promise<number> => {
            const count = (): number => panel.el.querySelectorAll('button, textarea').length;
            for (let i = 0; i < 50 && count() < 3; i++) await new Promise((r) => { setTimeout(r, 100); });
            return count();
        };
        await away();
        modal.append(panel.el);
        const ahead = await drawn();
        panel.el.remove();
        await away();
        modal.append(panel.el);
        const back = await drawn();
        panel.el.querySelector('button')?.click();
        return { ahead, back, answers };
    });
    expect(found).toEqual({ ahead: 3, back: 3, answers: [{ option: 'yes' }] });
});

test('what is written instead of an approval starts on one line, and grows with it', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
        type Config = { requestUserInput(request: unknown): Promise<unknown> };
        const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
        void config.requestUserInput({ kind: 'approval', message: 'Allow it?', options: [{ value: 'yes', label: 'Approve' }], target: document.querySelector('aparte-chat') });
    });
    const field = page.locator('.aparte-approval-instruction').getByRole('textbox');
    const height = async () => (await field.boundingBox())!.height;
    const rest = await height();
    expect(rest).toBeGreaterThan(30);
    expect(rest).toBeLessThan(45);
    await field.click();
    await page.keyboard.type('Not this file,');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('the one beside it');
    expect(await height()).toBeGreaterThan(rest + 8);
});

test('a native popover wearing the popover recipe stays shut until it is opened', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<button id="opens" popovertarget="native" style="position:fixed;inset:8px auto auto 8px;z-index:99">Open</button><div class="aparte-popover" id="native" popover>Filters</div><div class="aparte-popover" id="plain">Always</div>');
    });
    const native = page.locator('#native');
    await expect(native).toBeHidden();
    await expect(page.locator('#plain'), 'the recipe on a plain box is untouched').toBeVisible();
    await page.locator('#opens').click();
    await expect(native).toBeVisible();
    await expect(native).toHaveCSS('display', 'flex');
    await page.keyboard.press('Escape');
    await expect(native).toBeHidden();
});

test.describe('on a phone', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 812 } });

    test('the buttons of the composer share one centre, under the text', async ({ page }) => {
        await page.goto('/');
        const chat = new ChatPage(page);
        await chat.waitUngated();
        const read = await page.evaluate(() => {
            const middle = (selector: string): number => { const r = document.querySelector(selector)!.getBoundingClientRect(); return r.top + r.height / 2; };
            const send = middle('.aparte-send-button');
            return { apart: Math.abs(send - middle('aparte-composer-add-attachment button')), under: send - document.querySelector('.aparte-ci-editor')!.getBoundingClientRect().bottom };
        });
        expect(read.apart).toBeLessThanOrEqual(1);
        expect(read.under).toBeGreaterThan(0);
    });

    test('the tabs of a question in steps are whole', async ({ page }) => {
        await page.goto('/');
        await page.evaluate(() => {
            type Config = { requestUserInput(request: unknown): Promise<unknown> };
            const config = (window as unknown as Record<symbol, Config>)[Symbol.for('aparte.globalConfig.2')]!;
            const pick = (title: string) => ({ type: 'enum', title, options: [{ value: 'a' }, { value: 'b' }] });
            void config.requestUserInput({
                message: 'Where should it go?',
                schema: { type: 'object', properties: { place: pick('Destination'), when: pick('Departure') } },
                target: document.querySelector('aparte-chat'),
            });
        });
        const rail = page.locator('.aparte-elic-steps');
        await expect(rail).toBeVisible();
        const cut = await rail.evaluate((el) => {
            const end = el.getBoundingClientRect().right;
            return Array.from(el.querySelectorAll('[role=tab]'), (tab) => tab.getBoundingClientRect().right > end + 1);
        });
        expect(cut).toEqual([false, false]);
        // And the row gives them the room the buttons above it do not take.
        const [railBox, panelBox] = [await rail.boundingBox(), await page.locator('.aparte-elic-panel').boundingBox()];
        expect(panelBox!.x + panelBox!.width - (railBox!.x + railBox!.width)).toBeLessThan(40);
    });
});
