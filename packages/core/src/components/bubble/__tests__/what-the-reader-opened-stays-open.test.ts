// @vitest-environment jsdom
/**
 * What the reader opened, the reply does not close.
 *
 * Two things a reply does on its own took a block away from somebody reading it: the turn's
 * fold shut over it once a text followed, since only a click on the fold's own line counted as
 * the reader's; and the answer's first words folded the reasoning, opened or not.
 *
 * Only a gesture counts. A row an app opens by default was opened by nobody, or every fold of
 * that app would stay open; and an app that closes a row itself is obeyed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import { registerDefaultRenderers } from '../../../renderers/index.js';
import type { AparteSegment, AparteToolCallSegment } from '../../../types/index.js';

type BubbleEl = HTMLElement & {
    addSegment(segment: AparteSegment): void;
    updateSegment(id: string, updates: Partial<AparteSegment>): void;
};

function streamingBubble(): BubbleEl {
    const el = document.createElement('aparte-chat-bubble') as BubbleEl;
    el.setAttribute('data-role', 'assistant');
    el.setAttribute('message-id', 'a1');
    el.setAttribute('streaming', '');
    document.body.appendChild(el);
    return el;
}

const thinking = (id: string, own: Partial<AparteSegment> = {}): AparteSegment => ({ id, type: 'thinking', content: 'hmm', isStreaming: true, ...own } as AparteSegment);
const call = (id: string, status: AparteToolCallSegment['status'] = 'resolved', own: Partial<AparteToolCallSegment> = {}): AparteSegment => ({
    id: `tool-${id}`, type: 'tool_call', toolCall: { id, name: 'search', input: { query: 'lake' } }, status, ...own,
} as AparteSegment);
const text = (id: string): AparteSegment => ({ id, type: 'text', content: 'words' } as AparteSegment);

const row = (el: HTMLElement, id: string) => el.querySelector<HTMLDetailsElement>(`[data-segment-id="${id}"]`)!;
const fold = (el: HTMLElement) => el.querySelector<HTMLDetailsElement>('.aparte-turn')!;
/** A click on a row's own line, as a person makes it: the browser toggles the disclosure. */
const press = (details: HTMLDetailsElement) => {
    const before = details.open;
    details.querySelector('summary')!.click();
    if (details.open === before) details.open = !before;
};

beforeEach(() => {
    registerDefaultRenderers();
    aparteGlobalConfig.registerToolDisplay('*', { details: true });
});
afterEach(() => {
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('a turn\'s fold', () => {
    describe('kept open while it works', () => {
        beforeEach(() => aparteGlobalConfig.setTurnSummary({ openWhileRunning: true }));

        it('stays open over a row opened before there was a fold', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            press(row(el, 'r1'));
            el.addSegment(call('a'));
            el.addSegment(text('t1'));
            expect(fold(el).open).toBe(true);
            expect(row(el, 'r1').open).toBe(true);
            el.removeAttribute('streaming');
            expect(fold(el).open, 'the end of the turn does not undo it either').toBe(true);
        });

        it('stays open over a row opened inside it', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            el.addSegment(call('a'));
            press(row(el, 'tool-a'));
            el.addSegment(text('t1'));
            expect(fold(el).open).toBe(true);
        });

        it('stays open over a call opened while it ran, whose row is drawn anew when it ends', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            el.addSegment(call('a', 'pending'));
            press(row(el, 'tool-a'));
            el.updateSegment('tool-a', { status: 'resolved', result: 'found' } as Partial<AparteSegment>);
            el.addSegment(text('t1'));
            expect(fold(el).open).toBe(true);
        });

        it('closes when the reader has closed the row again', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            el.addSegment(call('a'));
            press(row(el, 'r1'));
            press(row(el, 'r1'));
            el.addSegment(text('t1'));
            expect(fold(el).open).toBe(false);
        });

        it('closes over rows an app opens by default, which nobody opened', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1', { collapsed: false } as Partial<AparteSegment>));
            el.addSegment(call('a', 'resolved', { collapsed: false }));
            expect(row(el, 'r1').open).toBe(true);
            el.addSegment(text('t1'));
            expect(fold(el).open).toBe(false);
        });
    });

    describe('closed by default', () => {
        beforeEach(() => aparteGlobalConfig.setTurnSummary(true));

        it('is made open over a row the reader has open', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            press(row(el, 'r1'));
            el.addSegment(call('a'));
            expect(fold(el).open).toBe(true);
        });

        it('stays shut once the reader shuts it, whatever is open inside', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            press(row(el, 'r1'));
            el.addSegment(call('a'));
            press(fold(el));
            el.addSegment(call('b'));
            expect(fold(el).open).toBe(false);
        });

        it('is made around a row without taking the keyboard from its reader', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1'));
            const line = row(el, 'r1').querySelector('summary')!;
            line.tabIndex = 0;   // jsdom does not count a summary among what takes the focus
            line.focus();
            press(row(el, 'r1'));
            el.addSegment(call('a'));
            expect(fold(el).contains(line)).toBe(true);
            expect(document.activeElement).toBe(line);
        });

        it('is made closed when nothing in it was opened by the reader', () => {
            const el = streamingBubble();
            el.addSegment(thinking('r1', { collapsed: false } as Partial<AparteSegment>));
            el.addSegment(call('a'));
            expect(fold(el).open).toBe(false);
        });
    });
});

describe('a reasoning block, as the answer starts', () => {
    /** What the client writes when the answer's first words arrive (`stream-adapter.ts`). */
    const settles = { collapsed: true, isStreaming: false } as Partial<AparteSegment>;

    it('stays open when the reader opened it', () => {
        const el = streamingBubble();
        el.addSegment(thinking('r1'));
        press(row(el, 'r1'));
        el.updateSegment('r1', settles);
        expect(row(el, 'r1').open).toBe(true);
        expect(row(el, 'r1').querySelector('.aparte-thinking-label')!.classList.contains('aparte-shimmer'), 'settled all the same').toBe(false);
    });

    it('folds when an app opened it, and nobody touched it', () => {
        const el = streamingBubble();
        el.addSegment(thinking('r1', { collapsed: false } as Partial<AparteSegment>));
        el.updateSegment('r1', settles);
        expect(row(el, 'r1').open).toBe(false);
    });

    it('closes when an app closes it, whoever opened it', () => {
        const el = streamingBubble();
        el.addSegment(thinking('r1'));
        press(row(el, 'r1'));
        el.updateSegment('r1', { collapsed: true } as Partial<AparteSegment>);
        expect(row(el, 'r1').open).toBe(false);
    });
});
