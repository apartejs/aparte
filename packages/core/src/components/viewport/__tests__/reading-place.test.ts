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
let surface: HTMLElement;
let place: ReadingPlace;
let busy: boolean;
const moved = vi.fn();

const rows = (): HTMLElement[] => [...surface.children] as HTMLElement[];
const total = (): number => heights.reduce((sum, h) => sum + h, 0);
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
    busy = false;
    moved.mockReset();
    surface = document.createElement('div');
    document.body.replaceChildren(surface);
    let scrollTop = 0;
    Object.defineProperties(surface, {
        clientHeight: { get: () => VIEW }, clientWidth: { get: () => 800 }, scrollHeight: { get: total },
        scrollTop: { get: () => scrollTop, set: (y: number) => { scrollTop = Math.max(0, Math.min(y, total() - VIEW)); } },
    });
    surface.getBoundingClientRect = () => box(0, VIEW);
    surface.scrollBy = ((to: ScrollToOptions) => { surface.scrollTop += to.top!; }) as typeof surface.scrollBy;
    heights.forEach((_, i) => {
        const row = document.createElement('div');
        row.getBoundingClientRect = () => box(heights.slice(0, i).reduce((sum, h) => sum + h, 0) - scrollTop, heights[i]!);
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
