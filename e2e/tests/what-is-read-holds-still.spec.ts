/**
 * What is read holds still while one goes back up a conversation: it follows the hand, and nothing else moves it.
 *
 * A message never drawn counts for 320 px (`contain-intrinsic-size`, bubble.css) and takes its real height as it comes in
 * from above. All that is read under it then moved by the difference, most often against the hand: 9 jumps of 50 to 250 px
 * in 40 notches of a wheel, in the three engines, in 1.21.0 too. The browser's own anchoring is off on the thread (it fought
 * the follow of a reply), and would not do: Firefox holds the message that changes, not the one under it.
 *
 * Every frame, on every example: core draws the messages in a box of its own, a wrapper's framework in the element itself.
 */
import { test, expect, type Page } from '@playwright/test';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';
import { readingOf, watchReading, type ReadFrame } from '../helpers/frames.js';
import { waitForStill } from '../helpers/settle.js';

/** In the message itself: a chat holds a picture that has to be fetched. */
const PICTURE = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><rect width="400" height="260" fill="teal"/></svg>').toString('base64')}`;

/** Replies of very different heights, the shortest first: a line, paragraphs, a block of code, a table, a picture. */
function longThread(messages: number): { id: string; role: string; content: string; timestamp: number }[] {
    const paragraphs = (n: number) => Array.from({ length: n }, () => 'A paragraph of a reply, long enough for two lines or so on a screen of this width, as they often are. '.repeat(2)).join('\n\n');
    const replies = [
        'Short.',
        paragraphs(3),
        `The code:\n\n\`\`\`js\n${Array.from({ length: 30 }, (_, i) => `const line${i} = ${i};`).join('\n')}\n\`\`\``,
        paragraphs(14),
        `A table.\n\n| Day | Place |\n| --- | --- |\n${Array.from({ length: 12 }, (_, i) => `| ${i + 1} | Lille |`).join('\n')}`,
        paragraphs(1),
        `A picture.\n\n![A picture](${PICTURE})\n\nThere it is.`,
        paragraphs(6),
    ];
    return Array.from({ length: messages }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: i % 2 ? replies[(i >> 1) % replies.length]! : `Question ${i / 2 + 1}`, timestamp: 1 + i }));
}

/** A long conversation, opened from the list. */
async function openLongThread(page: Page, messages = longThread(80)): Promise<ChatPage> {
    await page.addInitScript((thread) => {
        sessionStorage.setItem('aparte-examples:conversations', JSON.stringify([['long', { id: 'long', title: 'A long one', createdAt: 1, updatedAt: 1, messages: thread }]]));
    }, messages);
    const chat = new ChatPage(page);
    await page.goto('/?persist&fast');
    await page.locator('aparte-conversation-list').getByText('A long one').click();
    await expect(page.locator('aparte-chat-bubble')).toHaveCount(messages.length);
    const box = (await chat.viewport.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    return chat;
}

/** The frames where what is read went up while the hand went to the earlier messages: two pixels are a rounding. */
const against = (frames: ReadFrame[]): string[] => frames.filter((f) => f.moved < -2).map((f) => `${f.id}: ${Math.round(f.moved)} px`);
const travelled = (frames: ReadFrame[]): number => frames.reduce((sum, f) => sum + f.moved, 0);

for (const { name, notch, every } of [
    { name: 'a notch at a time', notch: 100, every: 80 },
    { name: 'as fast as the wheel turns', notch: 240, every: 16 },
]) {
    test(`going back up, what is read follows the hand: ${name}`, async ({ page }) => {
        test.slow(); // a frame of a long thread takes a busy machine a tenth of a second, and there are hundreds
        const errors = collectPageErrors(page);
        await openLongThread(page);
        const { top, max } = await waitForStill(page, { frames: 10 });
        expect(max - top, 'it opens at its end').toBeLessThanOrEqual(1);
        await watchReading(page);
        for (let i = 0; i < 40; i++) {
            await page.mouse.wheel(0, -notch);
            await page.waitForTimeout(every);
        }
        await waitForStill(page, { frames: 10 });
        const frames = await readingOf(page);
        expect(against(frames), 'frames where it went the other way').toEqual([]);
        // Nor further than the hand: a message shorter or taller than it was counted for carried it away in one frame.
        expect(travelled(frames), 'it went up a good part of the thread').toBeGreaterThan(20 * notch);
        expect(travelled(frames), 'and no further than the wheel').toBeLessThan(40 * notch + 10);
        await expect(page.locator('aparte-chat-bubble[style*="contain"]'), 'what was drawn ahead is skipped again').toHaveCount(0);
        expect(errors, 'no uncaught page errors').toEqual([]);
    });
}

// A picture an app lets load, a diagram drawn in the end: it takes its room when the thread is at rest and somebody reads.
for (const { name, inside } of [{ name: 'a message higher up', inside: false }, { name: 'the message one reads, higher up in it', inside: true }]) {
    test(`what grows late leaves what is read where it is: ${name}`, async ({ page }) => {
        test.slow();
        await openLongThread(page);
        await waitForStill(page, { frames: 10 });
        // Up to the long reply: well into it, or where it begins.
        const longReply = page.locator('[message-id="m71"]');
        // In strides: a slow machine takes more than a second for each, and it is thousands of pixels away.
        await expect(async () => {
            const [reply, view] = await Promise.all([longReply.boundingBox(), page.locator('aparte-chat-viewport').boundingBox()]);
            const above = view!.y - reply!.y;
            const left = above - (inside ? 450 : -100);
            if (Math.abs(left) >= 100) {
                await page.mouse.wheel(0, -Math.max(-600, Math.min(600, left)));
                await waitForStill(page, { frames: 10 });
            }
            expect(Math.abs(left), `${above} px of the reply above the view`).toBeLessThan(100);
        }).toPass({ intervals: [0] });
        const { max } = await waitForStill(page, { frames: 10 });
        await watchReading(page, 'aparte-chat-bubble p');
        const grows = inside ? longReply.locator('p').first() : page.locator('[message-id="m69"] .aparte-message');
        // In a frame: read between two, the page shows a height that nobody is shown yet.
        await grows.evaluate((el: HTMLElement) => new Promise<void>((resolve) => { requestAnimationFrame(() => { el.style.paddingBottom = '260px'; resolve(); }); }));
        // At once where it is drawn, and as one comes near it where it is not (Firefox draws no further than the view).
        let hand = 0;
        await expect(async () => {
            if ((await waitForStill(page, { frames: 10 })).max - max > 200) return;
            await page.mouse.wheel(0, -40);
            hand += 40;
            expect((await waitForStill(page, { frames: 10 })).max - max, 'it took its room').toBeGreaterThan(200);
        }).toPass({ intervals: [0] });
        const frames = await readingOf(page);
        expect(against(frames), 'frames where what is read went the other way').toEqual([]);
        expect(travelled(frames), `it moved with the hand, ${hand} px, and no further`).toBeLessThan(hand + 3);
    });
}

test('a thread left a little short of its end stays there', async ({ page }) => {
    await openLongThread(page);
    await waitForStill(page, { frames: 10 });
    await page.mouse.wheel(0, -600);
    const { top, max } = await waitForStill(page, { frames: 30 });
    // Near enough for the next reply to be followed. Nothing comes: it is no reason to go there.
    await page.mouse.wheel(0, max - top - 30);
    await expect.poll(async () => { const now = await waitForStill(page, { frames: 30 }); return Math.abs(now.max - now.top - 30); }, 'it is where the hand left it').toBeLessThanOrEqual(2);
});

test('what one opens stays under the pointer, when its line is cut by the edge and is all its message shows', async ({ page }) => {
    const thread = longThread(80);
    thread[71]!.content = `<think>${Array.from({ length: 12 }, (_, i) => `I weighed point ${i + 1}.`).join('\n\n')}</think>`;
    await openLongThread(page, thread);
    await waitForStill(page, { frames: 10 });
    const line = page.locator('[message-id="m71"] summary').first();
    const cut = async () => (await page.locator('aparte-chat-viewport').boundingBox())!.y - (await line.boundingBox())!.y;
    await expect(async () => {
        const left = (await cut()) - 12;
        if (Math.abs(left) > 2) await page.mouse.wheel(0, -Math.max(-600, Math.min(600, left)));
        await waitForStill(page, { frames: 30 });
        expect(Math.abs((await cut()) - 12), 'twelve pixels of the line above the edge').toBeLessThanOrEqual(2);
    }).toPass({ intervals: [0] });
    const before = await cut();
    const box = (await line.boundingBox())!;
    await page.mouse.click(box.x + 30, box.y + box.height - 5);
    await expect(line.locator('..')).toHaveJSProperty('open', true);
    await waitForStill(page, { frames: 30 });
    expect(Math.abs((await cut()) - before), 'how far the line went').toBeLessThanOrEqual(1);
});

test('Home goes to the first message, through all those never drawn', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'no key scrolls a page here in this engine (transcript-keyboard.spec.ts)');
    const chat = await openLongThread(page);
    await waitForStill(page, { frames: 10 });
    // Under a wrapper the element itself scrolls, and takes the focus.
    await page.locator('aparte-chat-viewport[tabindex="0"], aparte-chat-viewport [tabindex="0"][role="log"]').first().focus();
    await page.keyboard.press('Home');
    await expect.poll(async () => (await waitForStill(page, { frames: 10 })).top).toBe(0);
    await expect(chat.bubbles('user').first()).toBeInViewport();
});
