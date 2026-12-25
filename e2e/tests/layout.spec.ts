/**
 * The shell layouts: `<aparte-split>` and the application shell.
 *
 * This is the only place any of it is proven. jsdom has no layout, no
 * `PointerEvent` and no pointer capture, so the split's unit suite asserts
 * attributes and listeners while the three things that can actually be wrong —
 * does the seam track the pointer, does a drag survive crossing an `<iframe>`, and
 * does the announced value match the pane the browser drew — need a real engine.
 *
 * Driven through the vanilla example's `?layout=split` and `?layout=shell`, which
 * exist for this: the chat beside a frame, and the same split inside a real
 * `.aparte-app-shell` with a sidebar that becomes a drawer.
 *
 * Every assertion here is geometry, an attribute the element wrote, or a painted colour
 * compared with the one the stylesheet asked for — never a pixel constant, because
 * three engines round differently and the viewport is the config's, not this file's.
 */

import { inflateSync } from 'node:zlib';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { installLlmMock, MOCK_ARTIFACT_MARK, MOCK_ARTIFACT_NO_ID, MOCK_ARTIFACT_REVISED, MOCK_ARTIFACT_TITLE } from '../helpers/mock-llm.js';
import { collectPageErrors } from '../helpers/actions.js';
import { ChatPage } from '../helpers/chat.js';
import { waitForStill } from '../helpers/settle.js';

/** The same phone box `responsive.spec.ts` uses, and under the split's 48rem breakpoint. */
const PHONE = { width: 390, height: 844 };

/**
 * The colour the engine painted at one point, from a screenshot clipped to it. The first
 * pixel of a PNG's first row is stored as is whatever the row's filter, because it has no
 * neighbour to be predicted from — so inflating the data is the whole decoder.
 */
async function paintedAt(page: Page, x: number, y: number): Promise<number[]> {
    const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
    const data: Buffer[] = [];
    for (let at = 8; at < png.length; ) {
        const length = png.readUInt32BE(at);
        if (png.toString('ascii', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
        at += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(data));
    return [raw[1]!, raw[2]!, raw[3]!]; // raw[0] is the row's filter byte
}

interface SplitBoxes {
    /** The container's inline size. */
    total: number;
    /** The primary (start) pane's inline size. */
    start: number;
    /** The free (end) pane's inline size. */
    end: number;
    /** The seam's own inline size. */
    handle: number;
    /** The seam's distance from the container's left edge, in page coordinates. */
    seamX: number;
}

/** Read the split's three tracks in one evaluate, so nothing races a reflow between them. */
async function boxes(page: Page): Promise<SplitBoxes> {
    return page.evaluate(() => {
        const split = document.querySelector('aparte-split')!;
        const handle = split.querySelector('.aparte-split__handle')!;
        const panes = Array.from(split.children).filter((c) => !c.classList.contains('aparte-split__handle'));
        const r = (el: Element) => el.getBoundingClientRect();
        return {
            total: r(split).width,
            start: r(panes[0]!).width,
            end: r(panes[panes.length - 1]!).width,
            handle: r(handle).width,
            seamX: r(handle).x,
        };
    });
}

/** The `position` attribute the element reflected — a commit, never a drag frame. */
async function reflected(split: Locator): Promise<number> {
    return Number(await split.getAttribute('position'));
}

/**
 * Drag the seam by `dx` CSS pixels.
 *
 * The first move is deliberately a whole half of the travel rather than a nudge: the
 * scrim goes in on `pointerdown`, so by the time it lands it is already the topmost
 * hit target — and that is the invariant worth exercising, since a scrim created
 * later would lose exactly this move to whatever it crossed. The rest arrives in
 * steps, so the seam is also driven by repeated `pointermove` at moving coordinates.
 * Both halves have to travel: Playwright interpolates from the CURRENT pointer
 * position, so a second move to the same point is three identical events and no
 * travel at all.
 */
async function dragSeam(page: Page, handle: Locator, dx: number): Promise<void> {
    const box = (await handle.boundingBox())!;
    const y = box.y + box.height / 2;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y);
    await page.mouse.move(x + dx, y, { steps: 3 });
    await page.mouse.up();
}

/**
 * Record every press, release, click and double-click on the page, with a timestamp
 * and the element it landed on. Armed before the gesture, read after it — the repo's
 * own rule for a WebKit red: instrument it, then decide whether it is noise.
 */
async function traceClicks(page: Page): Promise<() => Promise<string[]>> {
    await page.evaluate(() => {
        const log: string[] = [];
        (window as unknown as { __clicks: string[] }).__clicks = log;
        const t0 = performance.now();
        for (const name of ['pointerdown', 'pointerup', 'click', 'dblclick']) {
            document.addEventListener(name, (e) => {
                const el = e.target as HTMLElement | null;
                const where = el ? `${el.tagName.toLowerCase()}.${el.className || '(no class)'}` : 'null';
                log.push(`${(performance.now() - t0).toFixed(1)}ms ${name} -> ${where} detail=${(e as MouseEvent).detail}`);
            }, true);
        }
        document.addEventListener('aparte-split-resize', (e) => {
            const d = (e as CustomEvent<{ position: number; source: string }>).detail;
            log.push(`${(performance.now() - t0).toFixed(1)}ms resize -> ${d.position} (${d.source})`);
        });
    });
    return () => page.evaluate(() => (window as unknown as { __clicks: string[] }).__clicks);
}

/** Land on a layout with the model API mocked and an error collector armed. */
async function open(page: Page, layout: 'split' | 'shell'): Promise<{ errors: string[]; split: Locator; handle: Locator }> {
    const errors = collectPageErrors(page);
    await installLlmMock(page);
    await page.goto(`/?layout=${layout}`);
    const split = page.locator('aparte-split');
    await expect(split).toBeVisible();
    const handle = split.locator('.aparte-split__handle');
    return { errors, split, handle };
}

test.describe('the split, at desktop width', () => {
    test('the seam drags, and the panes still add up', async ({ page }) => {
        const { errors, split, handle } = await open(page, 'split');
        await expect(handle).toBeVisible();

        const before = await boxes(page);
        await dragSeam(page, handle, 140);
        const after = await boxes(page);

        expect(after.start, 'the primary pane must have grown').toBeGreaterThan(before.start + 100);
        expect(after.end, 'the free pane must have given way').toBeLessThan(before.end - 100);
        // The nested clamp in the grid template is the whole mechanism; if it dropped a
        // track the three would stop summing to the container.
        expect(Math.abs(after.start + after.handle + after.end - after.total)).toBeLessThanOrEqual(1);
        expect(after.seamX, 'the seam must have travelled with the pointer').toBeGreaterThan(before.seamX + 100);

        // Reflected on commit, and equal to what was drawn.
        expect(Math.abs((await reflected(split)) - (after.start / after.total) * 100)).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the drag continues over an iframe pane, and the scrim covers the viewport', async ({ page }) => {
        // On the SHELL layout on purpose: the scrim is `position: fixed`, so it only
        // covers the viewport while nothing between it and the root establishes a
        // containing block. The app shell is the realistic place for a `transform` or a
        // `container-type` to appear and break it silently.
        const { errors, split, handle } = await open(page, 'shell');
        await expect(page.locator('.aparte-app-shell')).toBeVisible();
        await expect(page.locator('iframe[title="Preview"]')).toBeVisible();

        const before = await boxes(page);
        const box = (await handle.boundingBox())!;
        const y = box.y + box.height / 2;
        const x = box.x + box.width / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();

        // Mid-drag: the scrim exists, is a child of the handle, and is the size of the
        // viewport rather than the size of the split.
        const scrim = await page.evaluate(() => {
            const el = document.querySelector('.aparte-split__scrim');
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
                parentIsHandle: el.parentElement?.classList.contains('aparte-split__handle') === true,
                x: r.x, y: r.y, w: r.width, h: r.height,
                vw: document.documentElement.clientWidth,
                vh: document.documentElement.clientHeight,
            };
        });
        expect(scrim, 'pointerdown must add the drag scrim').not.toBeNull();
        expect(scrim!.parentIsHandle, 'the scrim must be a child of the handle').toBe(true);
        expect(Math.abs(scrim!.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(scrim!.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(scrim!.w - scrim!.vw), 'the scrim must span the viewport, not the split').toBeLessThanOrEqual(1);
        expect(Math.abs(scrim!.h - scrim!.vh), 'the scrim must span the viewport, not the split').toBeLessThanOrEqual(1);

        // Now cross the frame. Every one of these coordinates is inside the iframe's
        // box; without the scrim the moves are delivered to the frame's document and
        // the seam stops dead where the frame begins.
        const frame = (await page.locator('iframe[title="Preview"]').boundingBox())!;
        for (const step of [0.25, 0.5, 0.75]) {
            await page.mouse.move(frame.x + frame.width * step, frame.y + frame.height / 2);
        }
        const mid = await boxes(page);
        expect(mid.seamX, 'the seam must still be tracking inside the frame').toBeGreaterThan(before.seamX + 100);

        await page.mouse.up();
        await expect(page.locator('.aparte-split__scrim')).toHaveCount(0);
        const after = await boxes(page);
        expect(Math.abs((await reflected(split)) - (after.start / after.total) * 100)).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('a pointer released over the iframe still commits', async ({ page }) => {
        const { errors, split, handle } = await open(page, 'split');
        const chat = new ChatPage(page);
        const readResizes = await chat.recordEvents<{ position: number; source: string }>('aparte-split-resize');

        const box = (await handle.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        const frame = (await page.locator('iframe[title="Preview"]').boundingBox())!;
        const releaseX = frame.x + frame.width / 2;
        const releaseY = frame.y + frame.height / 2;
        await page.mouse.move(releaseX, releaseY);
        await page.mouse.up();

        await expect(page.locator('.aparte-split__scrim')).toHaveCount(0);
        const after = await boxes(page);
        const drawn = (after.start / after.total) * 100;
        expect(Math.abs((await reflected(split)) - drawn), 'the reflected value must be the drawn one').toBeLessThanOrEqual(1);

        const events = await readResizes();
        expect(events.length, 'one commit for one gesture').toBe(1);
        expect(events[0]!.source).toBe('pointer');
        expect(Math.abs(events[0]!.position - drawn)).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the announced value is the rendered one, even against a min the drag cannot beat', async ({ page }) => {
        const { errors, split, handle } = await open(page, 'split');
        // First, at rest and before anything is overridden: the range published is the
        // ACHIEVABLE one, not the 0..100 of the requested scale. This is where the
        // numbers are non-degenerate — the `--aparte-split-min: 16rem` floor and the
        // 60% ceiling are both inside the scale — and it is the half of the Shoelace
        // bug that lives on the range rather than on the value.
        expect(Number(await handle.getAttribute('aria-valuemin')),
            'the floor announced must be the reachable one, not 0').toBeGreaterThan(1);
        expect(Number(await handle.getAttribute('aria-valuemax')),
            'the ceiling announced must be the reachable one, not 100').toBeLessThan(99);

        // A floor of 60% the pointer will be dragged straight through. A splitter that
        // announces the REQUESTED number says 5 while the pane sits at 60 — the bug this
        // asserts against rather than assumes away.
        await split.evaluate((el) => el.style.setProperty('--aparte-split-min', '60%'));
        await dragSeam(page, handle, -400);

        const after = await boxes(page);
        const drawn = (after.start / after.total) * 100;
        expect(drawn, 'the CSS floor must have held').toBeGreaterThan(55);

        const valuenow = Number(await handle.getAttribute('aria-valuenow'));
        expect(Math.abs(valuenow - drawn), `announced ${valuenow}, drawn ${drawn}`).toBeLessThanOrEqual(1);
        expect(Math.abs((await reflected(split)) - drawn)).toBeLessThanOrEqual(1);

        // And the value still sits inside the range — a cheap invariant rather than a
        // catch: with the floor raised to 60% the probe's two ends meet, so min, max
        // and now are one number. The assertion that can actually fail is the pair
        // above, taken before the override.
        const min = Number(await handle.getAttribute('aria-valuemin'));
        const max = Number(await handle.getAttribute('aria-valuemax'));
        expect(valuenow).toBeGreaterThanOrEqual(min - 1);
        expect(valuenow).toBeLessThanOrEqual(max + 1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the handle keeps the focus after a pointer drag', async ({ page }) => {
        // The Safari case: `pointerdown` calls `preventDefault()` to stop the drag
        // selecting text, which also costs the focus WebKit would not have given anyway.
        // The element hands it back by hand, and this is where that is visible.
        const { errors, handle } = await open(page, 'split');
        await dragSeam(page, handle, 80);

        const focused = await page.evaluate(() =>
            document.activeElement?.classList.contains('aparte-split__handle') === true);
        expect(focused, 'the seam must hold the focus a drag gave it').toBe(true);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('arrow keys resize the seam, one commit per press', async ({ page }) => {
        const { errors, split, handle } = await open(page, 'split');
        const chat = new ChatPage(page);
        const readResizes = await chat.recordEvents<{ position: number; source: string }>('aparte-split-resize');

        await handle.focus();
        const before = await boxes(page);
        for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');

        const after = await boxes(page);
        expect(after.start, 'five steps of 1% must be visible').toBeGreaterThan(before.start + 10);
        expect(after.seamX).toBeGreaterThan(before.seamX + 10);

        const events = await readResizes();
        expect(events.length, 'one event per keyup, never one per keydown').toBe(5);
        expect(new Set(events.map((e) => e.source))).toEqual(new Set(['keyboard']));
        expect(Math.abs((await reflected(split)) - (after.start / after.total) * 100)).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('a double click on the seam resets it', async ({ page }) => {
        // The most load-bearing assertion in the file, and the one that was red.
        //
        // A press that never moved releases ON the drag scrim — nothing captured the
        // pointer, because the capture waits for the first move so a click survives — and
        // WebKit works out what a `click` hit by walking that node's LIVE ancestors at
        // dispatch time. Removing the scrim inside the pointerup handler therefore fired
        // no click at all on WebKit, so no `dblclick`, so no reset; Chromium and Gecko
        // resolve the target earlier and were green throughout. The seam retires its
        // scrim instead of removing it, and this is where that is held.
        //
        // No retry loop. The failure was a defect, not a swallowed press, so a `toPass`
        // here would only hide it coming back. The trace is kept instead: a future red
        // arrives with the engine's own event log attached and does not have to be
        // re-diagnosed from a screenshot.
        const { errors, split, handle } = await open(page, 'split');
        const initial = await boxes(page);
        await dragSeam(page, handle, 150);
        expect((await boxes(page)).start).toBeGreaterThan(initial.start + 100);

        const readClicks = await traceClicks(page);
        try {
            await handle.dblclick();
            await expect(split).toHaveAttribute('position', '38', { timeout: 3_000 });
        } catch (error) {
            throw new Error(`${String(error)}\n\nthe seam's own event log:\n${(await readClicks()).join('\n')}`);
        }
        const after = await boxes(page);
        expect(Math.abs(after.start - initial.start), 'the seam must be back where it started').toBeLessThanOrEqual(2);
        // The other half of the retirement, and the only place a browser proves it: the
        // two presses a double-click is built from each leave an inert overlay behind,
        // and each has to go on its own. A dropped timer keeps every assertion above
        // green while the page collects one `position: fixed` overlay per click.
        await expect(page.locator('.aparte-split__scrim'),
            'a retired overlay must leave the document, not pile up').toHaveCount(0, { timeout: 2_000 });
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('right to left moves the other way', async ({ page }) => {
        const { errors, split, handle } = await open(page, 'split');
        // The computed direction, which is what the element reads — a host can flip one
        // subtree, and `document.dir` would not see it.
        await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
        await expect(split).toBeVisible();

        const before = await boxes(page);
        const beforePosition = await reflected(split);
        // In `rtl` the start pane is on the right, so a pointer travelling right makes
        // it SMALLER. Under a left-to-right reading of the same delta it would grow.
        await dragSeam(page, handle, 140);

        const after = await boxes(page);
        expect(after.start, 'the primary pane must have shrunk').toBeLessThan(before.start - 100);
        expect(await reflected(split)).toBeLessThan(beforePosition);
        expect(Math.abs(after.start + after.handle + after.end - after.total)).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});

test.describe('at phone width', () => {
    test.use({ viewport: PHONE });

    test('the split shows one pane, and the buttons switch it', async ({ page }) => {
        const { errors, split } = await open(page, 'split');
        await expect(split).toHaveAttribute('data-stacked', '');

        const pane = (which: 'start' | 'end') => page.locator(`[data-aparte-split-pane="${which}"]`);
        const chatPane = split.locator('aparte-chat');
        const previewPane = split.locator('.aparte-split__pane');

        // Entering the stacked state shows the chat, never a preview of nothing.
        await expect(split).toHaveAttribute('pane', 'start');
        await expect(chatPane).toBeVisible();
        await expect(previewPane).toBeHidden();
        // The seam goes with the pane it no longer separates — tab stop included.
        // Pinned first: `toBeHidden()` and a zero count are both true of a handle that
        // is not there at all, so a renamed or missing seam would satisfy them both.
        await expect(split.locator('.aparte-split__handle')).toHaveCount(1);
        await expect(split.locator('.aparte-split__handle')).toBeHidden();
        await expect(split.locator('.aparte-split__handle[tabindex]')).toHaveCount(0);

        await pane('end').click();
        await expect(split).toHaveAttribute('pane', 'end');
        await expect(previewPane).toBeVisible();
        await expect(chatPane).toBeHidden();

        await pane('start').click();
        await expect(chatPane).toBeVisible();
        await expect(previewPane).toBeHidden();

        const noSideScroll = await page.evaluate(() =>
            document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
        expect(noSideScroll, 'a stacked split must not widen the page').toBe(true);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the application shell opens and closes its drawer', async ({ page }) => {
        const { errors } = await open(page, 'shell');
        const sidebar = page.locator('aparte-sidebar');
        // The header's toggle: the sidebar carries one of its own too, inside the drawer.
        const toggle = page.locator('.aparte-app-header__toggle');

        // Under 48rem the sidebar leaves the grid and enters CLOSED: a narrow window
        // that opens on an overlay covering the chat is the wrong first screen.
        await expect(sidebar).toHaveAttribute('data-drawer', '');
        await expect(sidebar).toHaveAttribute('collapsed', '');
        await expect(toggle).toBeVisible();

        await toggle.click();
        await expect(sidebar).not.toHaveAttribute('collapsed', '');
        const scrim = page.locator('.aparte-sidebar__scrim');
        await expect(scrim).toHaveCount(1);

        // A click on the scrim closes it, and the focus goes back to what opened it.
        // Aimed PAST the drawer: the scrim spans the viewport from inside the sidebar
        // (`z-index: -1`, so the panel sits above it), and its top-left corner is under
        // the open panel — a click there lands on the sidebar's own header instead.
        await scrim.click({ position: { x: PHONE.width - 20, y: PHONE.height / 2 } });
        await expect(sidebar).toHaveAttribute('collapsed', '');
        await expect(scrim).toHaveCount(0);
        expect(await page.evaluate(() =>
            document.activeElement?.hasAttribute('data-aparte-sidebar-toggle') === true),
        ).toBe(true);

        // Opening it moves the focus INTO it — an overlay the next Tab walks past is an
        // overlay nobody can reach — and Escape then closes it from wherever focus is.
        // No `focus()` here on purpose: putting the focus in the drawer by hand is what
        // made this pass while Escape was answered only by the element itself.
        await toggle.click();
        await expect(sidebar).not.toHaveAttribute('collapsed', '');
        expect(await page.evaluate(() =>
            document.querySelector('aparte-sidebar')?.contains(document.activeElement) === true),
        ).toBe(true);
        await page.keyboard.press('Escape');
        await expect(sidebar).toHaveAttribute('collapsed', '');

        const noSideScroll = await page.evaluate(() =>
            document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
        expect(noSideScroll, 'the shell must not widen the page').toBe(true);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the open drawer is painted in its own ground, not dimmed by its scrim', async ({ page }) => {
        // The open drawer is a stacking context (fixed + z-index) and its scrim a child at
        // z-index -1, which paints ABOVE the context's own background: the whole panel came
        // out grey, and only the children with a ground of their own (the search field, the
        // selected row) stayed bright. Every check above is behaviour, so none saw it; this
        // one reads what the engine painted.
        const { errors } = await open(page, 'shell');
        const sidebar = page.locator('aparte-sidebar');
        await page.locator('.aparte-app-header__toggle').click();
        await expect(sidebar).not.toHaveAttribute('collapsed', '');
        await expect(page.locator('.aparte-sidebar__scrim')).toHaveCount(1);
        // The slide has landed: what is read below is the panel at rest.
        await expect.poll(() => sidebar.evaluate((el) => Math.round(el.getBoundingClientRect().left))).toBe(0);

        // A point of bare ground — the foot of the body region — and the colour the
        // stylesheet asked for, resolved by the engine itself.
        const probe = await page.evaluate(() => {
            const host = document.querySelector('aparte-sidebar')!;
            const r = host.querySelector('.aparte-sidebar__body')!.getBoundingClientRect();
            const x = Math.round(r.left + r.width / 2);
            const y = Math.round(r.bottom - 4);
            // Nothing between the point and the drawer may paint a ground of its own.
            for (let n = document.elementFromPoint(x, y); n && n !== host; n = n.parentElement) {
                const bg = getComputedStyle(n).backgroundColor;
                if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return { x, y, blocker: n.className };
            }
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
            ctx.fillStyle = getComputedStyle(host).backgroundColor;
            ctx.fillRect(0, 0, 1, 1);
            return { x, y, blocker: null, ground: [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)] };
        });
        expect(probe.blocker, 'the probe must land on bare ground').toBeNull();

        const painted = await paintedAt(page, probe.x, probe.y);
        for (const [i, channel] of ['red', 'green', 'blue'].entries()) {
            expect(Math.abs(painted[i]! - probe.ground![i]!), `${channel}: painted ${painted} for a ground of ${probe.ground}`)
                .toBeLessThanOrEqual(6);
        }
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});


/*
 * The shell follows the sidebar's own breakpoint. It folded at a fixed 48rem and hid every
 * sidebar not yet a drawer, so `breakpoint="30rem"` left nothing between 30 and 48rem — no
 * column, no drawer, a toggle that opened nothing — and a breakpoint over 48rem left a drawer
 * beside an empty first column.
 */
test.describe("the application shell, at the sidebar's own breakpoint", () => {
    test('a sidebar whose breakpoint is under the window stays a column, one over it folds the grid', async ({ page }) => {
        await page.setViewportSize({ width: 640, height: 800 });   // 40rem: under the old fixed 48rem
        const { errors } = await open(page, 'shell');
        const geometry = () => page.evaluate(() => {
            const shell = document.querySelector('.aparte-app-shell')!.getBoundingClientRect();
            const sidebar = document.querySelector('.aparte-app-shell > aparte-sidebar')!;
            const main = document.querySelector('.aparte-app-shell > .aparte-app-shell__main')!.getBoundingClientRect();
            const box = sidebar.getBoundingClientRect();
            return { drawer: sidebar.hasAttribute('data-drawer'), width: box.width, sidebarEnd: box.right - shell.left, mainStart: main.left - shell.left };
        });
        await page.evaluate(() => document.querySelector('.aparte-app-shell > aparte-sidebar')!.setAttribute('breakpoint', '30rem'));
        await expect.poll(async () => (await geometry()).drawer).toBe(false);
        const column = await geometry();
        expect(column.width, 'a column, not hidden').toBeGreaterThan(100);
        expect(column.mainStart, 'the chat beside it').toBeGreaterThanOrEqual(column.sidebarEnd - 1);

        await page.setViewportSize({ width: 900, height: 800 });   // 56rem: over the old 48rem
        await page.evaluate(() => document.querySelector('.aparte-app-shell > aparte-sidebar')!.setAttribute('breakpoint', '64rem'));
        await expect.poll(async () => (await geometry()).drawer).toBe(true);
        expect((await geometry()).mainStart, 'the grid folds on the drawer').toBeLessThan(2);
        const toggle = page.locator('.aparte-app-header__toggle');
        await expect(toggle, 'and its control is in the header').toBeVisible();
        // Over 48rem the header hid its toggle once the drawer was open: only `collapsed`
        // showed it. Open, a drawer keeps its control too.
        await toggle.click();
        await expect(page.locator('.aparte-app-shell > aparte-sidebar')).not.toHaveAttribute('collapsed', '');
        await expect(toggle, 'an open drawer keeps its control').toBeVisible();
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});

/*
 * `center-empty` and a conversation restored by script on load. The welcome painted, then the
 * composer slid down under a reader who had done nothing — a layout shift. The slide now waits
 * for a person (`data-glide`): before it, a restore lands in one frame; after a click, it glides.
 */
test.describe('center-empty and a restore', () => {
    test('a restore before any input lands in one frame; after a click, it glides', async ({ page }) => {
        const errors = collectPageErrors(page);
        await installLlmMock(page);
        await page.goto('/');
        const chat = page.locator('aparte-chat[center-empty]');
        await expect(chat).toHaveAttribute('data-empty', '');
        const restoreAndSample = () => page.evaluate(async () => {
            const host = document.querySelector('aparte-chat[center-empty]')!;
            const composer = host.querySelector('aparte-composer')!;
            const vp = host.querySelector('aparte-chat-viewport') as unknown as { appendMessage(m: object): void };
            const start = Math.round(composer.getBoundingClientRect().top);
            vp.appendMessage({ id: `r-${Math.random()}`, role: 'user', content: 'restored', timestamp: Date.now() });
            const tops: number[] = [];
            for (let i = 0; i < 24; i++) {
                await new Promise((r) => requestAnimationFrame(r));
                tops.push(Math.round(composer.getBoundingClientRect().top));
            }
            const end = tops[tops.length - 1]!;
            // How much of the way down the composer still had to go on the first frame after the restore.
            return { left: (tops[0]! - end) / (start - end), start, tops, glide: host.hasAttribute('data-glide') };
        });

        const before = await restoreAndSample();
        expect(before.glide, 'no input yet').toBe(false);
        expect(before.start - before.tops[23]!, 'the welcome centred the composer: there is a slide to measure').toBeLessThan(-80);
        expect(Math.abs(before.left), 'the composer lands in one frame').toBeLessThan(0.2);

        // A real click, on nothing in particular: a person is in the page now.
        await page.mouse.click(5, 5);
        await expect(chat).toHaveAttribute('data-glide');
        await page.evaluate(() => (document.querySelector('aparte-chat[center-empty] aparte-chat-viewport') as unknown as { setMessages(m: object[]): void }).setMessages([]));
        await expect(chat).toHaveAttribute('data-empty');
        await waitForStill(page, { selector: 'aparte-chat[center-empty] aparte-composer' });   // the glide back up settles
        const after = await restoreAndSample();
        expect(Math.abs(after.left), 'after a click, the composer is still on its way on the first frame').toBeGreaterThan(0.5);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    /*
     * A panel that opens over the composer during the slide (an approval asked by the reply's first
     * call). The send's glide was re-aimed one frame after the reply's bubble arrived, while that
     * bubble still counted its 320px placeholder (`contain-intrinsic-size`); the panel then took its
     * height from a transcript that was still small, gave the glide somewhere to go, and the slide
     * gave the room back: the messages went up 35px and came back, in 50ms. What will fit once the
     * centring's room is back does not scroll.
     */
    test('a panel opening during the slide does not make the messages go up and come back', async ({ page }) => {
        const errors = collectPageErrors(page);
        await installLlmMock(page);
        await page.goto('/');
        const chat = page.locator('aparte-chat[center-empty]');
        await expect(chat).toHaveAttribute('data-empty', '');
        await page.mouse.click(5, 5);
        await expect(chat).toHaveAttribute('data-glide');
        const sampled = await page.evaluate(async () => {
            const host = document.querySelector('aparte-chat[center-empty]')!;
            const composer = host.querySelector('aparte-composer')!;
            const vp = host.querySelector('aparte-chat-viewport') as unknown as { appendMessage(m: object): void };
            vp.appendMessage({ id: 'u-1', role: 'user', content: 'Run the whole test suite.', timestamp: Date.now() });
            vp.appendMessage({ id: 'a-1', role: 'assistant', content: Array.from({ length: 3 }, (_, i) => `Line ${i + 1} of the answer.`).join('\n\n'), timestamp: Date.now() });
            const user = host.querySelector('aparte-chat-bubble[data-role="user"]')!;
            await new Promise((r) => requestAnimationFrame(r));
            const panel = document.createElement('div');
            panel.style.height = '90px';
            composer.prepend(panel);
            const tops: number[] = [];
            for (let i = 0; i < 30; i++) {
                await new Promise((r) => requestAnimationFrame(r));
                tops.push(Math.round(user.getBoundingClientRect().top));
            }
            const surface = host.querySelector('.aparte-viewport-container')!;
            return { tops, fits: surface.scrollHeight <= surface.clientHeight + 1, sizes: `${surface.scrollHeight} in ${surface.clientHeight}` };
        });
        expect(sampled.fits, `precondition: the messages fit once the slide is over (${sampled.sizes})`).toBe(true);
        expect(Math.max(...sampled.tops) - Math.min(...sampled.tops), `the user's message, frame by frame: ${sampled.tops.join(' ')}`).toBeLessThanOrEqual(1);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});

/**
 * `single` flips the split between one pane and two. It used to jump: the sheet's one-pane
 * state takes the other pane out with `display: none`. The element now moves the tracks
 * itself for the length of the change. What can be wrong only shows in an engine: are there
 * frames in between, does it end exactly where the sheet would have put it, and does a
 * reader who asked for less motion get the change at once.
 */
test.describe('the split, between one pane and two', () => {
    interface Move {
        /** The start pane's width on every frame: it is what gives way, so it is what moves. */
        start: number[];
        /** The end pane's width on every frame it was displayed. */
        end: number[];
        moving: boolean;
        inline: string;
        endDisplay: string;
        endInline: string;
        /**
         * The CSS transitions running on the split's tracks right after the change. A count of
         * frames alone depends on how fast the engine paints: WebKit on a loaded CI runner gave
         * two frames for the whole 0.3s move. A transition that runs is the motion itself.
         */
        transitions: number;
    }

    /** Set `single` and read both panes on every frame until the split has settled. */
    async function sample(page: Page, single: boolean): Promise<Move> {
        return page.evaluate((to) => new Promise<Move>((resolve) => {
            const split = document.querySelector('aparte-split') as HTMLElement & { single: boolean };
            const [first, , last] = Array.from(split.children) as HTMLElement[];
            const start: number[] = [];
            const end: number[] = [];
            const began = performance.now();
            split.single = to;
            const transitions = split.getAnimations()
                .filter((a) => (a as Animation & { transitionProperty?: string }).transitionProperty?.startsWith('grid-template')).length;
            const tick = (): void => {
                start.push(Math.round(first!.getBoundingClientRect().width));
                if (getComputedStyle(last!).display !== 'none') end.push(Math.round(last!.getBoundingClientRect().width));
                const elapsed = performance.now() - began;
                if ((!split.hasAttribute('data-moving') && elapsed > 60) || elapsed > 3000) {
                    resolve({
                        start, end, moving: split.hasAttribute('data-moving'), inline: split.style.gridTemplateColumns,
                        endDisplay: getComputedStyle(last!).display, endInline: last!.style.inlineSize, transitions,
                    });
                } else {
                    requestAnimationFrame(tick);
                }
            };
            requestAnimationFrame(tick);
        }), single);
    }
    const widths = (page: Page): Promise<{ start: number; end: number; total: number }> =>
        page.evaluate(() => {
            const split = document.querySelector('aparte-split')!;
            const w = (el: Element): number => Math.round(el.getBoundingClientRect().width);
            return { start: w(split.children[0]!), end: w(split.children[2]!), total: w(split) };
        });
    /** Frames where the start pane is neither at its two-pane size nor at the full width. */
    const between = (frames: number[], two: number, one: number): number => frames.filter((w) => w > two + 8 && w < one - 8).length;

    test('the other pane leaves and arrives in motion, and ends where the sheet puts it', async ({ page }) => {
        const { errors } = await open(page, 'split');
        const at = await widths(page);
        expect(at.end, 'there is a second pane to move').toBeGreaterThan(200);

        const closing = await sample(page, true);
        expect(closing.transitions, 'closing: the tracks are in a transition').toBeGreaterThanOrEqual(1);
        expect(between(closing.start, at.start, at.total), `closing: ${closing.start.join(',')}`).toBeGreaterThanOrEqual(1);
        expect(closing.start.every((w, i, all) => i === 0 || w >= all[i - 1]! - 1), 'closing: the pane that stays only grows').toBe(true);
        // The pane that leaves is covered, not squeezed: it keeps its size to the last frame.
        expect(closing.end.every((w) => Math.abs(w - at.end) <= 1), `closing, the leaving pane: ${closing.end.join(',')}`).toBe(true);
        // Nothing of the move is left: the sheet's one-pane state, and nothing written inline.
        expect(closing.moving).toBe(false);
        expect(closing.inline).toBe('');
        expect(closing.endDisplay).toBe('none');
        expect(closing.endInline).toBe('');

        const opening = await sample(page, false);
        expect(opening.transitions, 'opening: the tracks are in a transition').toBeGreaterThanOrEqual(1);
        expect(between(opening.start, at.start, at.total), `opening: ${opening.start.join(',')}`).toBeGreaterThanOrEqual(1);
        expect(opening.start.every((w, i, all) => i === 0 || w <= all[i - 1]! + 1), 'opening: the pane that was alone only shrinks').toBe(true);
        // The pane that arrives is uncovered at the size it will have: nothing in it re-wraps on the way.
        expect(opening.end.every((w) => Math.abs(w - at.end) <= 1), `opening, the arriving pane: ${opening.end.join(',')}`).toBe(true);
        expect(opening.moving).toBe(false);
        expect(opening.inline).toBe('');
        expect(opening.endInline).toBe('');
        expect(await widths(page), 'back at the sizes it had').toEqual(at);
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('a second change before the first has ended settles on the last one', async ({ page }) => {
        await open(page, 'split');
        const at = await widths(page);
        const settled = await page.evaluate(() => new Promise<{ moving: boolean; inline: string; single: boolean; endInline: string }>((resolve) => {
            const split = document.querySelector('aparte-split') as HTMLElement & { single: boolean };
            split.single = true;
            setTimeout(() => { split.single = false; }, 90);
            setTimeout(() => resolve({
                moving: split.hasAttribute('data-moving'), inline: split.style.gridTemplateColumns, single: split.single,
                endInline: (split.children[2] as HTMLElement).style.inlineSize,
            }), 1000);
        }));
        expect(settled).toEqual({ moving: false, inline: '', single: false, endInline: '' });
        expect(await widths(page)).toEqual(at);
    });

    test('a reader who asked for less motion gets the change at once', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page, 'split');
        const at = await widths(page);
        const closing = await sample(page, true);
        expect(between(closing.start, at.start, at.total), `closing: ${closing.start.join(',')}`).toBe(0);
        expect(closing.transitions, 'no transition at all').toBe(0);
        expect(closing.endDisplay).toBe('none');
        const opening = await sample(page, false);
        expect(between(opening.start, at.start, at.total), `opening: ${opening.start.join(',')}`).toBe(0);
        expect(await widths(page)).toEqual(at);
    });

    test('a pane named while the split moves does not change the size it comes back to', async ({ page }) => {
        // What a host does to show a panel: two panes, then which one. The second attribute
        // commits a position, and it used to be read from tracks that were halfway.
        const { split } = await open(page, 'split');
        const at = await widths(page);
        const position = await split.getAttribute('position');
        await split.evaluate((el) => { (el as HTMLElement & { single: boolean }).single = true; });
        await expect(split).not.toHaveAttribute('data-moving');
        await split.evaluate((el) => {
            const host = el as HTMLElement & { single: boolean; pane: string };
            host.single = false;
            host.pane = 'end';
        });
        await expect(split).not.toHaveAttribute('data-moving');
        expect(await split.getAttribute('position')).toBe(position);
        expect(await widths(page)).toEqual(at);
    });

    test('stacked by its breakpoint, the split has one pane either way and moves nothing', async ({ page }) => {
        await page.setViewportSize(PHONE);
        await open(page, 'split');
        const moved = await page.evaluate(() => {
            const split = document.querySelector('aparte-split') as HTMLElement & { single: boolean };
            split.single = true;
            const closing = split.hasAttribute('data-moving');
            split.single = false;
            return { stacked: split.hasAttribute('data-stacked'), closing, opening: split.hasAttribute('data-moving') };
        });
        expect(moved).toEqual({ stacked: true, closing: false, opening: false });
    });
});

/**
 * The chat beside its documents: `<aparte-artifact-panel>` in the split's other pane, wired
 * by `connectArtifactPanel` (the vanilla example's `?layout=document`).
 *
 * The whole chain, in an engine: the tag becomes a card, the card's Open button shows the
 * document in the panel and opens the pane, the model reads the document's id in the history
 * and rewrites it, and the panel shows two versions of ONE document. The mock reads the id in
 * the request it is sent, as a model would, so a tag that came back without it fails here.
 */
test.describe('the chat beside its documents', () => {
    async function openDocuments(page: Page): Promise<{ errors: string[]; chat: ChatPage; split: Locator; panel: Locator }> {
        const errors = collectPageErrors(page);
        await installLlmMock(page, { scenario: 'artifact-revise' });
        await page.goto('/?layout=document');
        const split = page.locator('aparte-split');
        await expect(split).toBeVisible();
        return { errors, chat: new ChatPage(page), split, panel: page.locator('aparte-artifact-panel') };
    }
    /** How far apart two boxes' vertical centres are. */
    const offRow = (a: { y: number; height: number } | null, b: { y: number; height: number } | null): number =>
        Math.abs((a!.y + a!.height / 2) - (b!.y + b!.height / 2));

    test('with no document yet, the chat has the whole width and the panel draws nothing', async ({ page }) => {
        const { errors, split, panel } = await openDocuments(page);
        await expect(split).toHaveAttribute('single', '');
        await expect(panel).toHaveAttribute('data-empty', '');
        await expect(panel).toBeHidden();
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('a card opens its document in the panel, and Close gives the focus back to the card', async ({ page }) => {
        // Wide enough for the header to be one row: under 26rem of pane it takes two, which the
        // phone test below covers. The projects' own viewports sit on either side of that.
        await page.setViewportSize({ width: 1440, height: 900 });
        const { errors, chat, split, panel } = await openDocuments(page);
        await chat.sendAndSettle('write me a page', { expect: 'Tell me what to change' });

        // The wiring turned the card's Open button on; nothing opens by itself.
        const open = chat.segment('artifact-card').first().getByRole('button', { name: 'Open', exact: true });
        await expect(open).toBeVisible();
        await expect(split).toHaveAttribute('single', '');

        await open.click();
        await expect(split).not.toHaveAttribute('single');
        await expect(split, 'the pane has arrived').not.toHaveAttribute('data-moving');
        await expect(panel).toBeVisible();
        const title = panel.locator('.aparte-art-panel__title');
        await expect(title).toHaveText(MOCK_ARTIFACT_TITLE);
        await expect(title).toBeFocused();
        // One version: no arrows. The card's tabs and buttons sit in the panel's header row.
        await expect(panel.locator('.aparte-art-panel__versions')).toBeHidden();
        const header = await title.boundingBox();
        expect(offRow(await panel.getByRole('tab', { name: 'Code' }).boundingBox(), header), 'the tabs are on the row of the title').toBeLessThan(header!.height);
        expect(offRow(await panel.getByRole('button', { name: 'Copy' }).boundingBox(), header), 'Copy is on the row of the title').toBeLessThan(header!.height);
        await expect(panel.getByRole('button', { name: 'Open', exact: true }), 'an open document has no Open button').toHaveCount(0);

        // A page is the model's code: it is shown as source, and runs only on a press.
        await expect(panel.locator('[data-pane="code"]')).toContainText(`<h1>${MOCK_ARTIFACT_MARK}</h1>`);
        await expect(panel.locator('iframe')).toHaveCount(0);
        await panel.getByRole('tab', { name: 'Preview' }).click();
        const frame = panel.locator('iframe');
        await expect(frame).toHaveCount(1);
        const body = await panel.locator('.aparte-art-card__body').boundingBox();
        const box = await frame.boundingBox();
        expect(box!.height, 'the preview fills the pane, not a fixed card height').toBeGreaterThan(body!.height - 4);

        await panel.locator('.aparte-art-panel__close').click();
        await expect(split).toHaveAttribute('single', '');
        await expect(open).toBeFocused();
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('the model rewrites the document it reads the id of: two versions of one document', async ({ page }) => {
        const { errors, chat, panel } = await openDocuments(page);
        await chat.sendAndSettle('write me a page', { expect: 'Tell me what to change' });
        await chat.segment('artifact-card').first().getByRole('button', { name: 'Open', exact: true }).click();
        await expect(panel.locator('[data-pane="code"]')).toContainText(MOCK_ARTIFACT_MARK);

        await chat.sendAndSettle('make it better', { expect: 'Anything else' });

        // The id went to the model and came back: one document, at its second version, which
        // the panel followed because nobody had gone back to an older one.
        await expect(panel.locator('.aparte-art-panel__title')).not.toHaveText(MOCK_ARTIFACT_NO_ID);
        await expect(panel.locator('.aparte-art-panel__count')).toHaveText('2 / 2');
        await expect(panel.locator('[data-pane="code"]')).toContainText(MOCK_ARTIFACT_REVISED);
        const documents = await panel.evaluate((el) => (el as unknown as { readDocuments(): Array<{ versions: unknown[] }> }).readDocuments().map((d) => d.versions.length));
        expect(documents, 'one document with two versions, not two documents').toEqual([2]);

        // Back to the first version, and forward again.
        await panel.locator('.aparte-art-panel__version').first().click();
        await expect(panel.locator('.aparte-art-panel__count')).toHaveText('1 / 2');
        await expect(panel.locator('[data-pane="code"]')).not.toContainText(MOCK_ARTIFACT_REVISED);
        await panel.locator('.aparte-art-panel__version').last().click();
        await expect(panel.locator('[data-pane="code"]')).toContainText(MOCK_ARTIFACT_REVISED);

        // The older card in the conversation opens its own version.
        await chat.segment('artifact-card').first().getByRole('button', { name: 'Open', exact: true }).click();
        await expect(panel.locator('.aparte-art-panel__count')).toHaveText('1 / 2');
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });

    test('on a phone the panel is the second pane, full width, with a way back to the chat', async ({ page }) => {
        await page.setViewportSize(PHONE);
        const { errors, chat, split, panel } = await openDocuments(page);
        await chat.sendAndSettle('write me a page', { expect: 'Tell me what to change' });
        await chat.segment('artifact-card').first().getByRole('button', { name: 'Open', exact: true }).click();

        await expect(split).toHaveAttribute('data-stacked', '');
        await expect(split).toHaveAttribute('pane', 'end');
        await expect(panel).toBeVisible();
        const box = await panel.boundingBox();
        expect(box!.width, 'the panel takes the width of the phone').toBeGreaterThan(PHONE.width - 4);
        // Nothing is cut off on the right: the header fits, on two rows if it has to.
        const close = await panel.locator('.aparte-art-panel__close').boundingBox();
        expect(close!.x + close!.width).toBeLessThanOrEqual(PHONE.width);

        await panel.locator('.aparte-art-panel__close').click();
        await expect(split).toHaveAttribute('pane', 'start');
        await expect(panel).toBeHidden();
        expect(errors, `uncaught page errors:\n${errors.join('\n')}`).toEqual([]);
    });
});
