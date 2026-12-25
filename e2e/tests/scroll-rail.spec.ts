/**
 * `<aparte-scroll-rail>` on a real transcript, in a real engine.
 *
 * Its unit suite mounts un-upgraded elements in jsdom with stubbed observers, so it
 * proves the rail's logic and nothing of its behaviour — which is how the rail shipped
 * rebuilding itself every frame (its mutation observer watched the host subtree, the
 * rail included, and each rebuild replaced every tick) and clipping past sixteen ticks
 * on the long thread it exists for. Measured on 2026-09-05: 61 rebuilds a second at rest
 * in Chromium, 146 in Firefox, a fresh IntersectionObserver each; focus on a tick gone
 * within a frame; the current mark invisible at the bottom of a 40-turn chat; a jump
 * landing up to 1,213px off its message. None of it visible to a unit test.
 *
 * Driven through the vanilla example, the one that mounts a rail. Every assertion is a
 * count, an attribute the element wrote, or a relation between two boxes — never a
 * pixel constant, since three engines round differently.
 */

import { test, expect, type Page } from '@playwright/test';
import { installLlmMock, MOCK_REPLY_MARK } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';
import { waitForStill } from '../helpers/settle.js';

// Enough turns that 24px targets do not fit the rail at this height, so the pitch has
// to tighten — the case the rail used to clip.
const TURNS = 16;

// Short on purpose: sixteen 24px targets do not fit the rail this leaves, so the pitch
// has to tighten — and the assertion below checks which case the engine is in.
test.use({ viewport: { width: 1000, height: 480 } });

interface RailGeometry {
    ticks: number;
    /** The message id of the tick marked current, and whether its box lies in the rail's. */
    current: string | null;
    currentInRail: boolean;
    /** How many tick boxes lie inside the rail's box — all of them, or the rail clips. */
    ticksInRail: number;
    /** Distance between the first two ticks: the pitch, tightened under 24 when they would not fit. */
    pitch: number;
    /** The pitch the element wrote on itself, '' when the stylesheet's default fits. */
    hitSize: string;
    /** The rail's bottom edge sits above the composer: it spans the transcript, not the host. */
    aboveComposer: boolean;
    /** With a classic scrollbar, the rail does not sit on it: before it, or past it in its lane. */
    clearOfScrollbar: boolean;
    scrollbar: number;
    /** How far the surface is from its maximum scroll: 0 at the bottom. */
    fromMax: number;
    /** The rail's own height, which decides whether 24px targets fit. */
    railHeight: number;
}

async function geometry(page: Page): Promise<RailGeometry> {
    return page.evaluate(() => {
        const rail = document.querySelector('aparte-scroll-rail') as HTMLElement;
        const ticks = Array.from(rail.querySelectorAll<HTMLElement>('.aparte-scroll-rail__tick'));
        const surface = document.querySelector('.aparte-viewport-container') as HTMLElement;
        const composer = document.querySelector('aparte-composer') as HTMLElement;
        const rb = rail.getBoundingClientRect();
        const inRail = (el: Element) => { const b = el.getBoundingClientRect(); return b.top >= rb.top - 1 && b.bottom <= rb.bottom + 1; };
        const current = rail.querySelector<HTMLElement>('[aria-current="true"]');
        const sb = surface.getBoundingClientRect();
        const bar = surface.offsetWidth - surface.clientWidth;
        return {
            ticks: ticks.length,
            current: current?.dataset['messageId'] ?? null,
            currentInRail: current ? inRail(current) : false,
            ticksInRail: ticks.filter(inRail).length,
            pitch: ticks.length > 1 ? ticks[1]!.getBoundingClientRect().top - ticks[0]!.getBoundingClientRect().top : 0,
            hitSize: rail.style.getPropertyValue('--aparte-scroll-rail-hit-size'),
            aboveComposer: rb.bottom <= composer.getBoundingClientRect().top + 1,
            clearOfScrollbar: bar === 0 || rb.right <= sb.right - bar + 0.5 || rb.left >= sb.right - 0.5,
            scrollbar: bar,
            fromMax: surface.scrollHeight - surface.clientHeight - surface.scrollTop,
            railHeight: rb.height,
        };
    });
}

test.beforeEach(async ({ page }) => {
    await installLlmMock(page);
});

test('one tick per question, all of them in the rail, the current one visible — and the rail holds still', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');

    for (let i = 1; i <= TURNS; i++) await chat.sendAndSettle(`Question ${i}: what about topic ${i}?`);
    const rail = page.locator('aparte-scroll-rail');
    await expect(rail.locator('.aparte-scroll-rail__tick')).toHaveCount(TURNS);

    // The last question is the current one, and it is on screen: the rail did not clip it.
    // Polled, not read once: the mark comes from intersection observers, which report a
    // frame or two after the last turn landed — a one-shot read raced them on CI.
    const lastUserId = await chat.bubbles('user').last().getAttribute('message-id');
    await expect.poll(async () => (await geometry(page)).current, { message: 'at the end of the thread, the mark is the last question' }).toBe(lastUserId);
    const g = await geometry(page);
    expect(g.currentInRail).toBe(true);
    expect(g.ticksInRail, 'every tick lies in the rail: the pitch tightened rather than the rail clipping').toBe(TURNS);
    if (TURNS * 24 > g.railHeight) {
        expect(g.pitch, `${TURNS} targets of 24px in ${g.railHeight}px: the pitch tightened (hit-size written: '${g.hitSize}')`).toBeLessThan(24);
        expect(g.hitSize).not.toBe('');
    } else {
        expect(g.pitch, `${TURNS} targets of 24px fit ${g.railHeight}px: the stylesheet's pitch`).toBe(24);
        expect(g.hitSize).toBe('');
    }
    expect(g.aboveComposer, 'the rail spans the transcript, not the composer').toBe(true);
    expect(g.clearOfScrollbar, `the rail sits clear of a ${g.scrollbar}px scrollbar`).toBe(true);

    // At rest, the rail is not rebuilt: not one mutation in most of a second. Each record
    // is NAMED (what, on which element, from what to what), not counted: a bare "2" on a
    // slow runner cannot say whether the current mark moved, a tick was replaced, or the
    // rail followed a late resize — and each of those is a different verdict.
    const idle = await page.evaluate(async () => {
        const rail = document.querySelector('aparte-scroll-rail')!;
        const t0 = performance.now();
        const seen: string[] = [];
        const mo = new MutationObserver((records) => {
            for (const r of records) {
                const target = r.target as Element;
                const at = `${Math.round(performance.now() - t0)}ms`;
                const who = `<${target.tagName.toLowerCase()} class="${target.className}">`;
                seen.push(r.type === 'attributes'
                    ? `${at} ${r.attributeName} on ${who}: "${r.oldValue}" → "${target.getAttribute(r.attributeName!)}"`
                    : `${at} ${r.type} on ${who}: +${r.addedNodes.length} −${r.removedNodes.length}`);
            }
        });
        mo.observe(rail, { childList: true, subtree: true, attributes: true, attributeOldValue: true });
        await new Promise((r) => setTimeout(r, 700));
        mo.disconnect();
        return seen;
    });
    expect(idle, 'rail mutations at rest').toEqual([]);

    // Focus survives on a tick, and the arrows walk them.
    const third = rail.locator('.aparte-scroll-rail__tick').nth(2);
    await third.focus();
    await page.waitForTimeout(300);
    await expect(third).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rail.locator('.aparte-scroll-rail__tick').nth(3)).toBeFocused();
    await page.keyboard.press('End');
    await expect(rail.locator('.aparte-scroll-rail__tick').last()).toBeFocused();

    expect(errors).toEqual([]);
});

test('a click lands the transcript on the message, marks its tick, and keeps the mark', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    for (let i = 1; i <= TURNS; i++) await chat.sendAndSettle(`Question ${i}: what about topic ${i}?`);

    const rail = page.locator('aparte-scroll-rail');
    const fifth = rail.locator('.aparte-scroll-rail__tick').nth(4);
    const targetId = await fifth.getAttribute('data-message-id');
    await fifth.click();

    // The jump is announced first, then the transcript settles on the message — the
    // rail re-aligns if `content-visibility` left it off — and the mark is the clicked tick.
    await expect.poll(async () => page.evaluate((id) => {
        const bubble = document.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
        const surface = document.querySelector('.aparte-viewport-container')!;
        return Math.abs(Math.round(bubble.getBoundingClientRect().top - surface.getBoundingClientRect().top));
    }, targetId), { timeout: 6_000 }).toBeLessThanOrEqual(1);
    await expect(fifth).toHaveAttribute('aria-current', 'true');
    // And it stays: the observer's mid-scroll opinions do not move it once settled. Sampled
    // every frame past the rail's own hold (150ms of stillness, during which it forces the
    // mark), since a single look as the view went still saw only the hold.
    await waitForStill(page);
    const keptThrough = await page.evaluate((id) => new Promise<boolean>((resolve) => {
        const tick = document.querySelector(`.aparte-scroll-rail__tick[data-message-id="${id}"]`)!;
        const until = performance.now() + 600;
        const sample = (): void => {
            if (tick.getAttribute('aria-current') !== 'true') return resolve(false);
            if (performance.now() > until) return resolve(true);
            requestAnimationFrame(sample);
        };
        sample();
    }), targetId);
    expect(keptThrough, 'the mark outlasts the hold').toBe(true);
    expect((await geometry(page)).currentInRail).toBe(true);

    expect(errors).toEqual([]);
});

/*
 * A jump while a reply streams. The rail turns the follow off before it jumps, and the jump is
 * smooth: its first frame moves a few pixels, still within the bottom threshold, which the
 * viewport read as the reader staying at the bottom — it armed the follow again, and the next
 * token pinned the view back down, aborting the jump.
 */
test('a jump while a reply streams stays on the message', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectPageErrors(page);
    // Paced, so the reply is still arriving after the jump lands. 18 frames x 400ms = 7.2s of
    // stream against a click, a landing and a 2s watch: frames x pace must outlast all three.
    await installLlmMock(page, { pace: 400 });
    const chat = new ChatPage(page);
    await page.goto('/');
    for (let i = 1; i <= 3; i++) await chat.sendAndSettle(`Question ${i}: what about topic ${i}?`, { expect: MOCK_REPLY_MARK });
    await chat.send('Question 4: and one more?');
    await expect(chat.sendButton).toHaveClass(/aparte-is-streaming/, { timeout: 10_000 });

    const tick = page.locator('aparte-scroll-rail .aparte-scroll-rail__tick').nth(1);
    const targetId = await tick.getAttribute('data-message-id');
    await tick.click();
    // Landed: the message at the top, and no longer moving. (The surface itself never goes
    // still while the reply grows below, so it is the message that is watched.)
    let previous = Number.NaN;
    await expect.poll(async () => {
        const offset = await page.evaluate((id) => {
            const bubble = document.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
            const surface = document.querySelector('.aparte-viewport-container')!;
            return Math.round(bubble.getBoundingClientRect().top - surface.getBoundingClientRect().top);
        }, targetId);
        const landed = offset === previous && Math.abs(offset) <= 24;
        previous = offset;
        return landed;
    }, { timeout: 6_000, intervals: [100] }).toBe(true);

    // Then watched every frame for 2s while the reply goes on arriving below it. Pulled back
    // toward the bottom, the view would travel down to it. What it may do is re-align by a few
    // pixels: a bubble above the message taking its real size, which the rail corrects.
    const watch = await page.evaluate((id) => new Promise<{ down: number; offset: number; grew: boolean }>((resolve) => {
        const bubble = document.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
        const surface = document.querySelector('.aparte-viewport-container') as HTMLElement;
        const replies = document.querySelectorAll('aparte-chat-bubble[data-role="assistant"]');
        const reply = replies[replies.length - 1]!;
        const start = (reply.textContent ?? '').length;
        const from = surface.scrollTop;
        const until = performance.now() + 2000;
        let down = 0;
        const sample = (): void => {
            down = Math.max(down, Math.round(surface.scrollTop - from));
            if (performance.now() < until) { requestAnimationFrame(sample); return; }
            resolve({
                down,
                offset: Math.round(bubble.getBoundingClientRect().top - surface.getBoundingClientRect().top),
                grew: (reply.textContent ?? '').length > start,
            });
        };
        sample();
    }), targetId);
    expect(watch.grew, 'the reply kept arriving during the watch, so something could have pulled the view').toBe(true);
    expect(watch.down, 'the view was not pulled toward the bottom while the reply streamed').toBeLessThanOrEqual(40);
    expect(Math.abs(watch.offset), 'and it is still on the message').toBeLessThanOrEqual(24);
    expect(errors).toEqual([]);
});

/*
 * The rail's lane. It floats over the transcript's end edge, and in a column that reaches that
 * edge — a 760px chat with no reading-width cap — the long lines ran under the ticks.
 */
test('no line runs under the rail, and the composer keeps the messages\' end edge', async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 900 });
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await page.evaluate(() => (document.querySelector('aparte-chat') as HTMLElement).style.setProperty('--aparte-message-max-width', 'none'));
    for (let i = 1; i <= 3; i++) await chat.sendAndSettle(`Question ${i}: ${'a long line that should reach the end edge of the column '.repeat(4)}`);
    const rail = page.locator('aparte-scroll-rail');
    await expect(rail.locator('.aparte-scroll-rail__tick')).toHaveCount(3);
    const drawn = await page.evaluate(() => {
        const railBox = document.querySelector('aparte-scroll-rail')!.getBoundingClientRect();
        const texts = [...document.querySelectorAll('aparte-chat-bubble .aparte-content, aparte-chat-bubble .aparte-segments')]
            .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
        const row = document.querySelector('aparte-chat-bubble[data-role="assistant"] .aparte-message')!.getBoundingClientRect();
        const shell = document.querySelector('.aparte-composer-shell')!.getBoundingClientRect();
        return { railStart: railBox.left, textEnd: Math.max(...texts.map((r) => r.right)), rowEnd: row.right, shellEnd: shell.right, n: texts.length };
    });
    expect(drawn.n, 'text to measure').toBeGreaterThan(2);
    expect(drawn.textEnd, `the text ends at ${drawn.textEnd}, the rail starts at ${drawn.railStart}`).toBeLessThanOrEqual(drawn.railStart);
    expect(Math.abs(drawn.shellEnd - drawn.rowEnd), 'the composer and the messages share their end edge').toBeLessThanOrEqual(1.5);
    expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
});

/*
 * On a touch screen the rail is hidden (a 2px tick is no target for a finger), and its lane went
 * with it: the chat kept 28px at its end edge for a rail that never shows, and on a phone the
 * column stood off-centre, the text stopping well short of the right edge.
 */
test.describe('on a touch screen', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 420, height: 860 } });

    test('the rail is hidden, and the chat keeps no lane for it', async ({ page }) => {
        const errors = collectPageErrors(page);
        const chat = new ChatPage(page);
        await page.goto('/');
        await chat.sendAndSettle('Question 1');
        const measured = await page.evaluate(() => {
            const chatEl = document.querySelector('aparte-chat') as HTMLElement;
            const surface = document.querySelector('.aparte-viewport-container')!.getBoundingClientRect();
            const row = document.querySelector('aparte-chat-bubble[data-role="assistant"] .aparte-message')!.getBoundingClientRect();
            return {
                coarse: matchMedia('(pointer: coarse)').matches,
                rail: getComputedStyle(document.querySelector('aparte-scroll-rail')!).display,
                lane: getComputedStyle(chatEl).paddingInlineEnd,
                start: row.left - surface.left,
                end: surface.right - row.right,
            };
        });
        expect(measured.coarse, 'the page sees a touch screen').toBe(true);
        expect(measured.rail).toBe('none');
        expect(measured.lane).toBe('0px');
        expect(Math.abs(measured.end - measured.start), `as much room at the end (${measured.end}) as at the start (${measured.start})`).toBeLessThanOrEqual(1.5);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});

/*
 * A message out of view is not drawn, and keeps the height it had. Firefox lost its bottom padding
 * when the message also said `overflow: hidden`: the thread moved by that much for every message
 * that came into view, under the hand of whoever scrolled up, and a jump landed off its message.
 */
test('a message keeps its height out of view', async ({ page, browserName }) => {
    const chat = new ChatPage(page);
    await page.goto('/');
    await chat.sendAndSettle('Question 1');
    await chat.sendAndSettle('Question 2');
    const heights = () => page.locator('aparte-chat-bubble').evaluateAll((all) => all.slice(0, 2).map((e) => Math.round(e.getBoundingClientRect().height)));
    const drawn = await heights();
    for (let i = 3; i <= 6; i++) await chat.sendAndSettle(`Question ${i}`);
    // The others draw further out of view than six short turns reach.
    if (browserName === 'firefox') {
        await expect.poll(() => page.locator('.aparte-message').first().evaluate((e) => e.checkVisibility({ contentVisibilityAuto: true })), 'the first message is not drawn any more').toBe(false);
    }
    expect(await heights()).toEqual(drawn);
});

/*
 * A jump under a header that floats over the transcript (`--aparte-top-inset`). `scrollIntoView`
 * lands the message below the surface's scroll padding, and the rail's landing check measured from
 * the surface's top: it read the inset as a miss and scrolled again, pass after pass.
 */
test('a jump under a header lands below it, without chasing the inset', async ({ page }) => {
    test.setTimeout(120_000);
    const chat = new ChatPage(page);
    await page.goto('/');
    for (let i = 1; i <= 6; i++) await chat.sendAndSettle(`Question ${i}: what about topic ${i}?`);
    await page.evaluate(() => {
        (document.querySelector('aparte-chat') as HTMLElement).style.setProperty('--aparte-top-inset', '48px');
        const w = window as unknown as { __jumps: number };
        w.__jumps = 0;
        const real = Element.prototype.scrollIntoView;
        Element.prototype.scrollIntoView = function (this: Element, ...args: Parameters<Element['scrollIntoView']>) {
            if (this.tagName === 'APARTE-CHAT-BUBBLE') w.__jumps++;
            return real.apply(this, args);
        };
    });
    const second = page.locator('aparte-scroll-rail .aparte-scroll-rail__tick').nth(1);
    const targetId = await second.getAttribute('data-message-id');
    await second.click();
    await expect(second).toHaveAttribute('aria-current', 'true');
    // A fixed wait on purpose, not `waitForStill`: the rail realigns in passes with pauses
    // between them, so the view is briefly still before the last one, and the count below is
    // only meaningful once every pass has had its chance to run.
    await page.waitForTimeout(1500);
    const landed = await page.evaluate((id) => {
        const bubble = document.querySelector(`aparte-chat-bubble[message-id="${id}"]`)!;
        const surface = document.querySelector('.aparte-viewport-container')!;
        return { off: Math.round(bubble.getBoundingClientRect().top - surface.getBoundingClientRect().top), jumps: (window as unknown as { __jumps: number }).__jumps };
    }, targetId);
    expect(Math.abs(landed.off - 48), `lands at the header's edge (${landed.off}px)`).toBeLessThanOrEqual(2);
    // The first jump plus at most MAX_ALIGN_PASSES (4) realignments: chasing the inset spent all
    // of them (5). A pass or two is the rail's own catch-up on `content-visibility` (WebKit).
    expect(landed.jumps, 'the landing check settles instead of chasing the inset to its last pass').toBeLessThan(5);
});

/** Set a conversation in one call: `count` messages, the replies `replyRepeat` sentences long. */
async function setConversation(page: Page, count: number, replyRepeat: number): Promise<void> {
    await page.evaluate(([n, repeat]) => {
        const prose = 'A long answer, the kind that runs for screens. '.repeat(repeat);
        const messages = Array.from({ length: n }, (_, i) => ({
            id: `m${i}`,
            role: i % 2 ? 'assistant' : 'user',
            content: i % 2 ? prose : `Question ${Math.floor(i / 2)}?`,
            timestamp: Date.now(),
        }));
        (document.querySelector('aparte-chat-viewport') as HTMLElement & { setMessages(m: unknown[]): void }).setMessages(messages);
    }, [count, replyRepeat] as const);
}

/*
 * Measured in Chromium on 2026-11-02: a reader who wheeled up through long replies was still
 * marked on the last question seven questions later. A question is short, a wheel step carries
 * it across the reading band between two frames, and an empty band kept the old mark.
 */
test('the mark follows a reader who wheels up through long replies', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await expect(chat.viewport).toBeVisible();
    await setConversation(page, 20, 90);
    await expect(page.locator('aparte-scroll-rail .aparte-scroll-rail__tick')).toHaveCount(10);
    await waitForStill(page, { frames: 10 });
    const box = (await page.locator('aparte-chat-viewport').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // The question the reader is under, by the rail's own rule: the last one while it is on
    // screen at all, else the last whose top is above the reading band's lower edge.
    const under = () => page.evaluate(() => {
        const surface = (document.querySelector('.aparte-viewport-container') as HTMLElement).getBoundingClientRect();
        const questions = [...document.querySelectorAll<HTMLElement>('aparte-chat-bubble[data-role="user"]')];
        const last = questions.at(-1)!.getBoundingClientRect();
        if (last.bottom > surface.top && last.top < surface.bottom) return questions.at(-1)!.getAttribute('message-id');
        const edge = surface.top + surface.height * 0.3;
        return (questions.filter((q) => q.getBoundingClientRect().top < edge).at(-1) ?? questions[0]!).getAttribute('message-id');
    });
    const marked = () => page.evaluate(() => (document.querySelector('aparte-scroll-rail [aria-current="true"]') as HTMLElement | null)?.dataset['messageId'] ?? null);
    const walked = new Set<string>();
    // Twelve steps, and more until the walk has crossed what is asked of it below: a step is 265px in
    // Firefox and 700 in Chromium, so a count of them says nothing of how far the reader went.
    for (let step = 0; step < 12 || (walked.size <= 3 && step < 40); step++) {
        await page.mouse.wheel(0, -700);
        await waitForStill(page, { frames: 6 });
        const expected = await under();
        walked.add(expected!);
        await expect.poll(marked, { message: `wheel step ${step}: the reader is under ${expected}` }).toBe(expected);
    }
    expect(walked.size, 'the walk crossed several questions').toBeGreaterThan(3);
    expect(errors).toEqual([]);
});

/*
 * Measured in Chromium on 2026-11-02: after a 1000-message conversation, a 20-message one kept
 * 6px ticks where 24px fit. The rail measured its room from its own height, and a rail is as
 * tall as its ticks: once tightened, its height was the tightened list.
 */
test('after a long conversation, a short one gets its full pitch back', async ({ page }) => {
    const errors = collectPageErrors(page);
    const chat = new ChatPage(page);
    await page.goto('/');
    await expect(chat.viewport).toBeVisible();
    const rail = page.locator('aparte-scroll-rail');
    const hitSize = () => rail.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--aparte-scroll-rail-hit-size'));
    await setConversation(page, 200, 1);
    await expect(rail.locator('.aparte-scroll-rail__tick')).toHaveCount(100);
    await expect.poll(hitSize, { message: 'a hundred ticks do not fit at 24px: tightened' }).not.toBe('');
    await setConversation(page, 6, 1);
    await expect(rail.locator('.aparte-scroll-rail__tick')).toHaveCount(3);
    await expect.poll(hitSize, { message: 'three ticks fit at the default pitch: the stylesheet decides again' }).toBe('');
    const pitch = await rail.evaluate((el) => {
        const t = el.querySelectorAll('.aparte-scroll-rail__tick');
        return t[1]!.getBoundingClientRect().top - t[0]!.getBoundingClientRect().top;
    });
    expect(pitch, 'the default 24px pitch, not the 6px floor').toBeGreaterThanOrEqual(23);
    expect(errors).toEqual([]);
});
