/**
 * A double click on a control that becomes something else under the pointer is one act.
 *
 * Many people double-click everything, and three of the chat's controls change as soon as they are
 * pressed: a question leaves its place to the next one, Send becomes Stop, Stop becomes Send. The
 * second click of the pair used to land on what had just appeared, so a tool ran that nobody had
 * read a word about, a draft left on its own, and a reply was cut as it started.
 *
 * Real mouse presses, on purpose: `button.click()` has no click count, and jsdom has no pointer.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { ChatPage } from '../helpers/chat.js';

/** The first option of a question on screen, whichever kind it is. */
const FIRST = '.aparte-approval-option, .aparte-elic-option--command';
const ASKED = '.aparte-elic-message';
const DRAFT = 'a draft for later';

/** `times` clicks in the middle of `target`, `gap` ms apart, counted as one series as a system does. */
async function clicks(page: Page, target: Locator, times = 2, gap = 110): Promise<void> {
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let clickCount = 1; clickCount <= times; clickCount++) {
        if (clickCount > 1) await page.waitForTimeout(gap);
        await page.mouse.down({ clickCount });
        await page.mouse.up({ clickCount });
    }
}

/** Two buttons to choose from, or an answer already there that the composer's button submits. */
type Kind = 'approval' | 'question' | 'ready answer';
type Asking = { __answers: string[] };
const answers = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as Asking).__answers);

/**
 * Two questions at once, as two calls of one step ask them: the second opens as soon as the first
 * is answered. Asked of the page's own copy of core, not through a reply: a chat that keeps its
 * conversations writes the answer first, and what is under the second click would depend on the disk.
 */
async function askTwice(page: Page, kind: Kind): Promise<void> {
    await openChat(page);
    await ask(page, kind);
    await expect(page.locator(ASKED)).toHaveText('Read the mail?');
}

async function openChat(page: Page): Promise<void> {
    await page.goto('/');
    await expect(page.locator('aparte-composer')).toBeVisible();
}

async function ask(page: Page, kind: Kind): Promise<void> {
    await page.evaluate(async (kind) => {
        const url = performance.getEntriesByType('resource').map((e) => e.name).find((name) => /\/core\/src\/index\.ts(\?|$)/.test(name))!;
        const { requestUserInput } = await import(/* @vite-ignore */ url) as typeof import('@aparte/core');
        const given = (window as unknown as Asking).__answers = [] as string[];
        for (const message of ['Read the mail?', 'Wire the money?']) {
            void requestUserInput({
                message, target: document.querySelector<HTMLElement>('aparte-composer'),
                ...(kind === 'approval'
                    ? { kind, options: [{ value: 'yes', label: 'Allow', tone: 'affirm' as const }, { value: 'no', label: 'Deny', tone: 'deny' as const }] }
                    : { schema: kind === 'question' ? { type: 'enum' as const, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }], allowOther: false } : { type: 'boolean' as const, default: true } }),
            }).then((answer) => { given.push(`${message} ${(answer as { content?: { option?: string } }).content?.option ?? answer.action}`); });
        }
    }, kind);
}

/**
 * The time a person takes to read the question on screen. From the frame that draws it, as the chat
 * counts the half second it takes no click: a slow machine shows a question well after it was asked.
 */
const read = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => setTimeout(done, 700)); }));

// 110 ms is a quick double click, 350 a slow one; 700 is what a system can be set to for somebody
// whose hand is slower, and only the series says those two clicks go together.
for (const gap of [60, 110, 350, 700]) {
    test(`a double click on Allow answers the question that was read, and not the next one (${gap} ms)`, async ({ page }) => {
        await askTwice(page, 'approval');
        await read(page);

        await clicks(page, page.locator(FIRST).first(), 2, gap);

        await read(page);
        expect(await answers(page)).toEqual(['Read the mail? yes']);
        await expect(page.locator(ASKED)).toHaveText('Wire the money?');

        // And a person who has read it answers it with one click.
        await clicks(page, page.locator(FIRST).first(), 1);
        await expect.poll(() => answers(page)).toEqual(['Read the mail? yes', 'Wire the money? yes']);
    });
}

test('a double click on an answer does not answer the next question', async ({ page }) => {
    await askTwice(page, 'question');
    await read(page);
    await clicks(page, page.locator(FIRST).first());
    await read(page);
    expect(await answers(page)).toEqual(['Read the mail? accept']);
});

for (const gap of [110, 350, 700]) {
    test(`a double click on Submit does not submit the next question (${gap} ms)`, async ({ page }) => {
        await askTwice(page, 'ready answer');
        const submit = page.locator('aparte-composer-send[data-act="submit"] button');
        await read(page);
        await clicks(page, submit, 2, gap);
        await read(page);
        expect(await answers(page)).toEqual(['Read the mail? accept']);
        await expect(page.locator(ASKED)).toHaveText('Wire the money?');
        await submit.click();
        await expect.poll(() => answers(page)).toHaveLength(2);
    });
}

test('the end of a double click on an answer does not stop the reply', async ({ page }) => {
    await installLlmMock(page, { scenario: 'slow', delayMs: 4000 });
    const chat = new ChatPage(page);
    await openChat(page);
    await chat.waitUngated();
    // Sent from the keyboard: the button has not been pressed yet, in this chat.
    for (const text of ['hello', 'and then?']) {
        await expect(chat.sendAct).toHaveAttribute('data-act', 'send', { timeout: 15_000 });
        await chat.editor.fill(text);
        await chat.editor.press('Enter');
        await expect(chat.sendAct).toHaveAttribute('data-act', 'stop');
    }
    const stop = (await chat.sendButton.boundingBox())!;
    await ask(page, 'question');
    // The option covers the place the composer's button comes back to, as a narrow window has it.
    await page.addStyleTag({ content: '.aparte-elic-option--command:first-of-type > * { position: fixed; inset: 0; z-index: 9999; }' });
    await page.locator(FIRST).first().press('Enter');
    await expect(page.locator(ASKED)).toHaveText('Wire the money?');
    await read(page);

    await page.mouse.move(stop.x + stop.width / 2, stop.y + stop.height / 2);
    await page.mouse.down({ clickCount: 1 });
    await page.mouse.up({ clickCount: 1 });
    await expect(page.locator(ASKED)).toHaveCount(0);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });

    await expect(chat.bubbles('assistant')).toHaveCount(2);
    await expect(chat.lastReply).toContainText(MOCK_REPLY_MARK);
});

test('after a double click on Allow, Escape still refuses the next question', async ({ page }) => {
    await askTwice(page, 'approval');
    await read(page);
    await clicks(page, page.locator(FIRST).first());
    await read(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => answers(page)).toEqual(['Read the mail? yes', 'Wire the money? no']);
});

test('a key held down on Allow answers the question that was read, and not the next one', async ({ page }) => {
    await openChat(page);
    // Asked from a button, each question gives it the focus back and the next one takes it: a finger
    // slow to leave the key said yes to all of them.
    await page.evaluate(() => { document.body.insertAdjacentHTML('afterbegin', '<button id="ask">Ask</button>'); document.querySelector<HTMLElement>('#ask')!.focus(); });
    await ask(page, 'approval');
    await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeFocused();
    for (let i = 0; i < 6; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(40); }
    await page.keyboard.up('Enter');
    expect(await answers(page)).toEqual(['Read the mail? yes']);
    await expect(page.locator(ASKED)).toHaveText('Wire the money?');
    await page.keyboard.press('Enter');
    await expect.poll(() => answers(page)).toEqual(['Read the mail? yes', 'Wire the money? yes']);
});

test('a space pressed to scroll the page approves nothing', async ({ page }) => {
    await openChat(page);
    // Nobody has the focus: the person is reading, and moves down the page with the space bar.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await ask(page, 'approval');
    await expect(page.locator(ASKED)).toHaveText('Read the mail?');
    await read(page);
    await page.keyboard.press('Space');
    await read(page);
    expect(await answers(page)).toEqual([]);
    // The keyboard is one Tab away from the options.
    await page.keyboard.press('Escape');
    await expect.poll(() => answers(page)).toEqual(['Read the mail? no']);
});

test('a double click on Skip does not skip the next question', async ({ page }) => {
    await askTwice(page, 'question');
    await read(page);
    await clicks(page, page.locator('.aparte-elic-skip'));
    await read(page);
    expect(await answers(page)).toEqual(['Read the mail? decline']);
});

test('a double click that brings a question back does not answer it', async ({ page }) => {
    await askTwice(page, 'approval');
    await page.locator('.aparte-elic-hide').click();
    const reveal = page.locator('.aparte-elic-reveal');
    await expect(reveal).toBeVisible();
    // Whatever the panel puts under the pointer as it opens: its option, in a layout of the app's own.
    await page.addStyleTag({ content: '.aparte-approval-panel:not([data-collapsed]) .aparte-approval-option--affirm { position: fixed; inset: 0; z-index: 9999; }' });

    await clicks(page, reveal);

    await read(page);
    expect(await answers(page)).toEqual([]);
});

test('a kit that gives its buttons the pointer back is answered no sooner', async ({ page }) => {
    type Timed = { __shown: number; __pressed: number };
    // The half second is counted in the page: a machine that took longer to press proves nothing, and asks again.
    await expect(async () => {
        await openChat(page);
        // As Material does inside its tabs: `pointer-events: none` around them stops nothing there.
        await page.addStyleTag({ content: '.aparte-approval-option button { pointer-events: auto !important; }' });
        await page.evaluate(() => {
            const timed = window as unknown as Timed;
            new MutationObserver((_, watch) => { if (document.querySelector('.aparte-approval-panel')) { timed.__shown = performance.now(); watch.disconnect(); } }).observe(document.body, { childList: true, subtree: true });
            addEventListener('click', () => { timed.__pressed = performance.now(); }, { capture: true, once: true });
        });
        await ask(page, 'approval');
        await clicks(page, page.locator(FIRST).first(), 1);
        expect(await page.evaluate(() => { const { __shown, __pressed } = window as unknown as Timed; return __pressed - __shown; }), 'pressed before anybody could read').toBeLessThan(450);
    }).toPass({ timeout: 60_000 });
    await read(page);
    expect(await answers(page)).toEqual([]);
    await clicks(page, page.locator(FIRST).first(), 1);
    await expect.poll(() => answers(page)).toEqual(['Read the mail? yes']);
});

for (const kind of ['approval', 'question'] as const) {
    test(`a click beside a narrow answer gives none: ${kind}`, async ({ page }) => {
        await askTwice(page, kind);
        // A kit whose buttons are as wide as their words: the rest of the row is empty, and nothing there says it can be pressed.
        await page.addStyleTag({ content: ':is(.aparte-approval-option, .aparte-elic-option--command) > * { width: max-content !important; }' });
        await read(page);
        const row = (await page.locator(FIRST).first().boundingBox())!, button = (await page.locator(FIRST).first().getByRole('button').boundingBox())!;
        expect(row.width - button.width, 'there is room beside it').toBeGreaterThan(100);
        await page.mouse.click(row.x + row.width - 20, row.y + row.height / 2);
        await read(page);
        expect(await answers(page)).toEqual([]);
        await expect(page.locator(ASKED)).toHaveText('Read the mail?');
        // A script written for the 1.x presses the row: its class was on the button.
        await page.locator(FIRST).first().evaluate((el) => (el as HTMLElement).click());
        await expect.poll(() => answers(page)).toHaveLength(1);
        await page.locator(FIRST).first().getByRole('button').click();
        await expect.poll(() => answers(page)).toHaveLength(2);
    });
}

test('a click made too early is the only one lost', async ({ page }) => {
    await askTwice(page, 'approval');
    await read(page);
    // The second question is there, a click comes at once, and the person clicks again and again.
    await clicks(page, page.locator(FIRST).first(), 5, 200);
    await expect.poll(() => answers(page)).toEqual(['Read the mail? yes', 'Wire the money? yes']);
});

test('the keyboard and a screen reader answer a question at once', async ({ page }) => {
    await openChat(page);
    // Enter on an option, and the click a screen reader makes, both have no click count: pressed
    // here in the very frame each question is drawn.
    await page.evaluate((first) => {
        const press = (): void => {
            const option = document.querySelector<HTMLElement>(first);
            if (option && !option.dataset['pressed']) { option.dataset['pressed'] = '1'; option.click(); }
            requestAnimationFrame(press);
        };
        press();
    }, FIRST);
    // Each option is pressed once, as it comes: one that made the keyboard wait, as it does a pointer,
    // would have left that press unheard, and its question open.
    await ask(page, 'approval');
    await expect.poll(() => answers(page)).toEqual(['Read the mail? yes', 'Wire the money? yes']);
});

/** A chat with a first reply in it: its composer is at the bottom, where it stays. */
async function chatWithAReply(page: Page, delayMs = 1500): Promise<ChatPage> {
    await installLlmMock(page, { scenario: 'slow', delayMs });
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('hello', { expect: MOCK_REPLY_MARK });
    return chat;
}

async function replying(page: Page): Promise<ChatPage> {
    const chat = await chatWithAReply(page);
    // Only Stop ends this one: on a slow machine a short reply was over before the click, and Send had come back under it.
    await installLlmMock(page, { scenario: 'slow', delayMs: 60_000 });
    await chat.send('and then?');
    await expect(chat.sendAct).toHaveAttribute('data-act', 'stop');
    await chat.editor.fill(DRAFT);
    return chat;
}

for (const gap of [60, 200, 350]) {
    test(`a double click on Stop keeps the draft in the field (${gap} ms)`, async ({ page }) => {
        const chat = await replying(page);

        await clicks(page, chat.sendButton, 2, gap);

        await expect(chat.sendAct).toHaveAttribute('data-act', 'send');
        await page.waitForTimeout(300);
        await expect(chat.editor).toHaveText(DRAFT);
        await expect(chat.bubbles('user')).toHaveCount(2);
    });

    test(`a double click on Send sends, and does not cut the reply (${gap} ms)`, async ({ page }) => {
        const chat = await chatWithAReply(page);
        await chat.editor.fill('and then?');

        await clicks(page, chat.sendButton, 2, gap);

        await expect(chat.bubbles('user')).toHaveCount(2);
        await expect(chat.lastReply).toContainText(MOCK_REPLY_MARK);
        await expect(chat.bubbles('assistant')).toHaveCount(2);
    });
}

test('pressing Stop again and again stops, and never sends', async ({ page }) => {
    const chat = await replying(page);
    await clicks(page, chat.sendButton, 5, 120);
    await expect(chat.editor).toHaveText(DRAFT);
    await expect(chat.bubbles('user')).toHaveCount(2);
});

test('a third press on what became Stop is somebody who wants it to stop', async ({ page }) => {
    const chat = await chatWithAReply(page, 4000);
    await chat.editor.fill('and then?');
    await clicks(page, chat.sendButton, 3, 120);
    await expect(chat.sendAct).toHaveAttribute('data-act', 'send', { timeout: 2000 });
});

test('one click after another does each act', async ({ page }) => {
    const chat = await replying(page);
    await clicks(page, chat.sendButton, 1);
    await expect(chat.sendAct).toHaveAttribute('data-act', 'send');
    await clicks(page, chat.sendButton, 1);
    await expect(chat.bubbles('user')).toHaveCount(3);
});
