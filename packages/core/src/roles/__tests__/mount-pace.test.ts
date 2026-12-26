// @vitest-environment jsdom
/**
 * A jump in a long transcript brings forty rows near the screen at once. Mounted together they are
 * one long frame; mounted a few at a time, the nearest first, the thread keeps moving.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { mountedRoles } from '../../kit.js';
import { letGo } from '../engine.js';
import { mountActions } from '../index.js';
import { page } from '../page.js';
import { forget, kit, seen } from './fake-kit.js';

const ROWS = 40;
const ROW_HEIGHT = 100;
let frames: (() => void)[];
/** The browser says what is near, in one go. */
let tell: () => void;
let thread: HTMLElement;
/** One frame of the browser: what was asked for this one runs, what it asks for waits for the next. */
const frame = (): void => { for (const run of frames.splice(0)) run(); };

beforeEach(() => {
    forget();
    frames = [];
    const near: Element[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('IntersectionObserver', class {
        constructor(private readonly said: (e: unknown[]) => void) {}
        observe(target: Element): void { near.push(target); tell = () => this.said(near.map((el) => ({ target: el, isIntersecting: true }))); }
        unobserve(): void {}
    });
    document.body.innerHTML = '<div data-aparte-chat><div class="aparte-viewport-container" style="overflow-y: auto"></div></div>';
    thread = document.querySelector('.aparte-viewport-container')!;
    aparteGlobalConfig.setKit(kit());
});
afterEach(() => {
    for (let i = 0; i < 40 && frames.length; i++) frame(); // the pump runs dry: it is one for the page
    for (const owner of [...page.owners.keys()]) letGo(owner);
    vi.unstubAllGlobals();
});

it('eight a frame at most, the nearest to the middle of the screen first, and all of them in the end', () => {
    const mounted: number[] = [];
    for (let i = 0; i < ROWS; i++) {
        const box = thread.appendChild(document.createElement('div'));
        const top = i * ROW_HEIGHT;
        box.getBoundingClientRect = () => ({ top, bottom: top + ROW_HEIGHT } as DOMRect);
        mountActions(box, { label: String(i), items: [{ id: `r${i}`, label: 'A' }], onAct() {} }, { owner: thread });
    }
    expect(mountedRoles().mounted, 'nothing before the browser says what is near').toBe(0);
    tell();
    let before = 0;
    let most = 0;
    for (let n = 0; n < 60 && frames.length; n++) {
        frame();
        const now = mountedRoles().mounted;
        most = Math.max(most, now - before);
        if (now > before) mounted.push(Number(seen['actions']!.props['label']));
        // The screen shows rows 0 to 7: they are all there after the first frame that mounts any.
        if (before === 0 && now > 0) expect([...thread.querySelectorAll('[data-aparte-part]')].map((el) => el.getAttribute('data-aparte-part')).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `r${i}`));
        before = now;
    }
    expect(most).toBe(8);
    expect(mountedRoles().mounted).toBe(ROWS);
    expect(mounted, 'each frame further away than the one before').toEqual([...mounted].sort((a, b) => a - b));
});

it('each thread waits for itself alone: four chats are as soon there as one', () => {
    document.body.innerHTML = '<div data-aparte-chat><div class="aparte-viewport-container" style="overflow-y: auto"></div></div>'.repeat(4);
    for (const one of document.querySelectorAll<HTMLElement>('.aparte-viewport-container')) {
        mountActions(one.appendChild(document.createElement('div')), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: one });
        tell();
    }
    let waited = 0;
    while (mountedRoles().mounted < 4 && waited < 300) { frame(); waited++; }
    expect(waited).toBeLessThanOrEqual(6);
});

it('a thread that never holds still keeps no other waiting', () => {
    document.body.innerHTML = '<div data-aparte-chat><div class="aparte-viewport-container" style="overflow-y: auto"></div></div>'.repeat(2);
    const [moving, calm] = [...document.querySelectorAll<HTMLElement>('.aparte-viewport-container')];
    let height = 0;
    Object.defineProperty(moving, 'scrollHeight', { get: () => (height += 10) });
    for (const one of [moving!, calm!]) {
        mountActions(one.appendChild(document.createElement('div')), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: one });
        tell();
    }
    for (let i = 0; i < 5; i++) frame();
    expect([moving!.querySelector('[data-aparte-part]'), calm!.querySelector('[data-aparte-part]') !== null]).toEqual([null, true]);
});

it('nothing while the thread still moves: it would be painted out of place', () => {
    let height = 1000;
    Object.defineProperty(thread, 'scrollHeight', { get: () => height });
    const box = thread.appendChild(document.createElement('div'));
    mountActions(box, { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: thread });
    tell();
    for (let i = 0; i < 10; i++) { height += 50; frame(); }
    expect(mountedRoles().mounted).toBe(0);
    for (let i = 0; i < 4; i++) frame();
    expect(mountedRoles().mounted).toBe(1);
});

it('a message more, or a conversation more, asks for no style more', () => {
    // Each read makes the browser work out every style again, since a row was put just before it: with a kit of
    // components, a thousand messages took four seconds.
    const list = document.body.firstElementChild!.appendChild(document.createElement('div'));
    const inMessage = (): HTMLElement => thread.appendChild(document.createElement('aparte-chat-bubble')).appendChild(document.createElement('div'));
    const inRow = (): HTMLElement => {
        const row = list.appendChild(document.createElement('div'));
        row.className = 'aparte-conv-item';
        return row.appendChild(document.createElement('span'));
    };
    const reads = (place: () => HTMLElement, rows: number): number => {
        const asked = vi.spyOn(globalThis, 'getComputedStyle');
        for (let i = 0; i < rows; i++) mountActions(place(), { label: 'R', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: thread });
        const { length } = asked.mock.calls;
        asked.mockRestore();
        return length;
    };
    for (const [what, place] of [['messages', inMessage], ['conversations', inRow]] as const) {
        expect(reads(place, 1), `${what}: the first looks for what scrolls`).toBeGreaterThan(0);
        expect(reads(place, 50), `${what}: the others know`).toBe(0);
    }
});

it('a box the layout does not see waits on what is around it: by itself it is never near the screen', () => {
    // As the browser: what has no box of its own is never said to be near.
    const seenBy = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
        observe(target: Element): void { seenBy(target); }
        unobserve(): void {}
    });
    const row = thread.appendChild(document.createElement('div'));
    const box = row.appendChild(document.createElement('span'));
    box.style.display = 'contents';
    mountActions(box, { label: 'Starters', items: [{ id: 'a', label: 'A' }], onAct() {} }, { owner: row });
    expect(seenBy).toHaveBeenCalledWith(row);
    expect(seenBy).not.toHaveBeenCalledWith(box);
});
