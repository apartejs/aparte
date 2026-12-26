// @vitest-environment jsdom
/**
 * When the scroll takes what a message above moved, and when it is left alone. jsdom lays nothing out: the thread here is a
 * stack of heights, and the ResizeObserver is called by hand where a browser would. That it holds in a browser, frame by
 * frame, is `e2e/tests/what-is-read-holds-still.spec.ts`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ReadingPlace } from '../reading-place.js';

const VIEW = 500;
let laidOut: () => void;
let heights: number[];
/** The height a message takes the first time it is drawn, when it is not the one it was counted for. */
let real: number | null;
let surface: HTMLElement;
let place: ReadingPlace;
let busy: boolean;
const moved = vi.fn();

const rows = (): HTMLElement[] => [...surface.children] as HTMLElement[];
/** Drawn, a message takes its height as soon as anybody reads the page, and keeps it. Those on the screen have theirs. */
const layOut = (): void => { if (real !== null) rows().slice(0, 33).forEach((row, i) => { if (row.style.contentVisibility === 'visible') heights[i] = real!; }); };
const total = (): number => { layOut(); return heights.reduce((sum, h) => sum + h, 0); };
const box = (top: number, height: number): DOMRect => ({ top, bottom: top + height, height }) as DOMRect;

/** The hand on the thread, then the scroll it made. */
function go(by: number, hand: Event = new Event('wheel'), following = false): void {
    place.hand(hand);
    surface.scrollTop += by;
    place.scrolled(following);
}
/** A message takes another height, and the page is laid out. */
function grow(row: number, height: number): void {
    heights[row] = height;
    laidOut();
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { laidOut = cb; } observe(): void {} unobserve(): void {} disconnect(): void { laidOut = () => {}; } });
    heights = Array.from({ length: 40 }, () => 100);
    real = null;
    busy = false;
    moved.mockReset();
    surface = document.createElement('div');
    document.body.replaceChildren(surface);
    let scrollTop = 0;
    Object.defineProperties(surface, {
        clientHeight: { get: () => VIEW }, clientWidth: { get: () => 800 }, scrollHeight: { get: total },
        // A thread that got shorter leaves it at its end.
        scrollTop: { get: () => (scrollTop = Math.min(scrollTop, total() - VIEW)), set: (y: number) => { scrollTop = Math.max(0, Math.min(y, total() - VIEW)); } },
    });
    surface.getBoundingClientRect = () => box(0, VIEW);
    surface.scrollBy = ((to: ScrollToOptions) => { surface.scrollTop += to.top!; }) as typeof surface.scrollBy;
    heights.forEach((_, i) => {
        const row = document.createElement('div');
        row.getBoundingClientRect = () => layOut() ?? box(heights.slice(0, i).reduce((sum, h) => sum + h, 0) - scrollTop, heights[i]!);
        surface.append(row);
    });
    place = new ReadingPlace({ surface: () => surface, list: () => surface, isRow: () => true, busy: () => busy, moved });
    surface.scrollTop = 2500;
});
afterEach(() => { place.release(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a message above that changes height', () => {
    it('is taken by the scroll, so that what is read stays where it is', () => {
        go(-100);
        const read = rows()[26]!.getBoundingClientRect().top;
        grow(20, 340);
        expect(surface.scrollTop).toBe(2640);
        expect(rows()[26]!.getBoundingClientRect().top).toBe(read);
        grow(20, 60);
        expect(rows()[26]!.getBoundingClientRect().top).toBe(read);
        expect(moved).toHaveBeenCalled();
    });

    it('is taken too when it still shows by a hair: what is read is what begins under it', () => {
        surface.scrollTop = 2599.5;
        go(-100);
        const read = rows()[25]!.getBoundingClientRect().top;
        expect(read, 'half a pixel of the one above').toBe(0.5);
        grow(24, 340);
        expect(rows()[25]!.getBoundingClientRect().top).toBe(read);
    });

    it('is left where it is when it is itself cut by the edge, and what opens in it is under that', () => {
        // The line that opens is all that shows of its message, cut by the edge: opened, it stays under the pointer.
        const line = document.createElement('summary');
        const message = document.createElement('div');
        rows()[24]!.append(message);
        message.append(line);
        message.getBoundingClientRect = () => rows()[24]!.getBoundingClientRect();
        line.getBoundingClientRect = () => box(rows()[24]!.getBoundingClientRect().top + 60, 32);
        surface.scrollTop = 2570;
        go(-100);
        expect(line.getBoundingClientRect().top, 'cut by the edge').toBe(-10);
        grow(24, 340);
        expect(line.getBoundingClientRect().top).toBe(-10);
    });

    it('is nothing to the scroll when it is the first that begins on the screen: what opens in it goes down', () => {
        go(-100);
        expect(rows()[24]!.getBoundingClientRect().top).toBe(0);
        grow(24, 340);
        expect(surface.scrollTop).toBe(2400);
    });

    it('is nothing to the scroll when it is under what is read', () => {
        go(-100);
        grow(30, 340);
        expect(surface.scrollTop).toBe(2400);
    });

    it.each([
        ['the reply is followed', () => go(-100, new Event('wheel'), true)],
        ['Home was pressed: the page is on its way', () => go(-100, new KeyboardEvent('keydown', { key: 'Home' }))],
        ['the thumb of the scrollbar is held', () => go(-100, new Event('pointerdown'))],
        ['nobody has a hand on it', () => { surface.scrollTop -= 100; place.scrolled(false); }],
        ['the viewport brings the thread somewhere', () => { go(-100); busy = true; }],
        ['somebody else scrolled since', () => { go(-100); surface.scrollTop = 1000; }],
        ['the messages changed since', () => { go(-100); place.changed(); }],
        ['it was released', () => { go(-100); place.release(); }],
    ])('is left alone when %s', (_, before) => {
        before();
        moved.mockClear();
        const at = surface.scrollTop;
        grow(5, 340);
        expect(surface.scrollTop).toBe(at);
        expect(moved).not.toHaveBeenCalled();
    });
});

describe('the messages above', () => {
    const drawn = (): number[] => rows().flatMap((row, i) => (row.style.contentVisibility === 'visible' ? [i] : []));

    it('are drawn a few a frame once the thread is at rest, then skipped again, with nothing left on them', () => {
        place.changed();
        expect(drawn()).toEqual([]);
        vi.advanceTimersByTime(150);
        const seen = new Set<number>();
        for (let frame = 0; frame < 20; frame++) {
            vi.advanceTimersByTime(16);
            const now = drawn();
            expect(now.length).toBeLessThanOrEqual(6);
            now.forEach((i) => seen.add(i));
            laidOut();
        }
        expect(seen.size, 'every one above, in a thread shorter than ten views').toBe(26);
        expect(rows().filter((row) => row.hasAttribute('style'))).toEqual([]);
    });

    it.each([
        ['under a hand', 200, () => go(-100)],
        ['at rest', 100, () => { place.changed(); vi.advanceTimersByTime(170); }],
    ])('take their height and the scroll with it at once, %s: whoever reads the page next sees the thread where it was', (_, left, draw) => {
        surface.scrollTop = 3400;
        real = 20; // counted for 100: shorter by more than what is left under the view
        draw();
        expect(drawn().length).toBeGreaterThan(0);
        // No ResizeObserver has run yet. A thread that seemed to be at its end hid the button that goes there, with the focus on it.
        expect(total() - VIEW - surface.scrollTop, 'what is left under the view').toBe(left);
    });

    it('go on holding what is read when the browser says the scroll they made: a picture that arrives then moves nothing', () => {
        surface.scrollTop = 3400;
        real = 20;
        place.changed();
        vi.advanceTimersByTime(170);
        const at = surface.scrollTop;
        expect(at, 'the scroll took what they moved').toBeLessThan(3400);
        const read = rows()[34]!.getBoundingClientRect().top;
        place.scrolled(false); // our own, a frame later
        real = null;
        grow(33, 340);
        expect(rows()[34]!.getBoundingClientRect().top).toBe(read);
        expect(surface.scrollTop).toBe(at + 240);
    });

    it('nearest the view are kept drawn while a hand moves the thread, and let go at rest', () => {
        go(-100);
        expect(drawn()).toEqual(expect.arrayContaining([24, 23, 14]));
        expect(drawn()).not.toContain(3);
        laidOut();
        go(-100);
        expect(drawn(), 'still').toEqual(expect.arrayContaining([23, 13]));
        for (let frame = 0; frame < 40; frame++) { vi.advanceTimersByTime(16); laidOut(); }
        expect(drawn()).toEqual([]);
    });

    it('are asked for by nobody once it is released', () => {
        place.changed();
        vi.advanceTimersByTime(150);
        place.release();
        vi.advanceTimersByTime(100);
        expect(drawn()).toEqual([]);
    });
});
