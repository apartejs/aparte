/**
 * What the chat's look draws on a chart itself: the calls it makes on the canvas, on charts made of
 * plain objects, since jsdom draws none.
 */
import { describe, it, expect } from 'vitest';
import { finish } from './finish.js';

type Chart = Parameters<typeof finish.afterDatasetsDraw>[0];
type Arc = { from: number; to: number; inner?: number; outer?: number; color?: string };

/** A canvas that says what was written on it; a letter is 7px wide. */
function canvas() {
    const written: { text: string; x: number; y: number; ink: string }[] = [];
    const boxes: { box: unknown[]; shadow: string; alpha: number }[] = [];
    let box: unknown[] = [];
    const ctx = {
        fillStyle: '', font: '', shadowColor: '', globalAlpha: 1,
        save() {}, restore() {}, beginPath() {},
        measureText: (text: string) => ({ width: text.length * 7 }),
        fillText(text: string, x: number, y: number) { written.push({ text, x: Math.round(x), y: Math.round(y), ink: ctx.fillStyle }); },
        roundRect(...given: unknown[]) { box = given; },
        fill() { boxes.push({ box, shadow: ctx.shadowColor, alpha: ctx.globalAlpha }); },
    };
    return { ctx, written, boxes };
}

function chart(type: string, values: unknown[], arcs: Arc[], more: { plugins?: Record<string, unknown>; hidden?: number; shown?: boolean } = {}) {
    const drawn = canvas();
    return {
        ...drawn,
        chart: {
            ctx: drawn.ctx,
            options: { locale: 'en-US', font: { family: 'Inter' }, ...(more.plugins ? { plugins: more.plugins } : {}) },
            data: { datasets: [{ data: values }] },
            getDatasetMeta: () => ({
                type,
                data: arcs.map(({ from, to, inner = 0, outer = 100, color = '#ffffff' }) => ({
                    options: { backgroundColor: color },
                    getProps: () => ({ x: 200, y: 200, startAngle: from, endAngle: to, innerRadius: inner, outerRadius: outer }),
                })),
            }),
            getDataVisibility: (i: number) => i !== more.hidden,
            isDatasetVisible: () => more.shown !== false,
        } as unknown as Chart,
    };
}

const HALF = Math.PI;

describe('the figure of a slice', () => {
    it('is written in the middle of each slice, in an ink that reads on its colour', () => {
        const { chart: pie, written } = chart('pie', [1200, 800], [{ from: 0, to: HALF, color: '#ffffff' }, { from: HALF, to: 2 * HALF, color: '#101010' }]);
        finish.afterDatasetsDraw(pie);
        expect(written.map(({ text, x, y }) => [text, x, y])).toEqual([['1,200', 200, 266], ['800', 200, 134]]);
        expect(written[0]!.ink).not.toBe(written[1]!.ink);
    });

    it('stands in the middle of a ring', () => {
        const { chart: ring, written } = chart('doughnut', [5], [{ from: 0, to: HALF, inner: 60, outer: 100 }]);
        finish.afterDatasetsDraw(ring);
        expect(written).toMatchObject([{ text: '5', x: 200, y: 280 }]);
    });

    it('is left out where it does not fit: a thin slice, a thin ring', () => {
        const slice = chart('pie', [1], [{ from: 0, to: 0.1 }]);
        finish.afterDatasetsDraw(slice.chart);
        const ring = chart('doughnut', [1], [{ from: 0, to: HALF, inner: 90, outer: 100 }]);
        finish.afterDatasetsDraw(ring.chart);
        expect([...slice.written, ...ring.written]).toEqual([]);
    });

    it('is left out of a slice the reader hid, of a value that is no number, of a hidden dataset', () => {
        const both: Arc[] = [{ from: 0, to: HALF }, { from: HALF, to: 2 * HALF }];
        const one = chart('pie', [4, 6], both, { hidden: 0 });
        finish.afterDatasetsDraw(one.chart);
        expect(one.written.map((w) => w.text)).toEqual(['6']);
        const none = chart('pie', [null, 'six'], both);
        finish.afterDatasetsDraw(none.chart);
        const hidden = chart('pie', [4, 6], both, { shown: false });
        finish.afterDatasetsDraw(hidden.chart);
        expect([...none.written, ...hidden.written]).toEqual([]);
    });

    it('is only for a pie, and never beside the labels an app already draws', () => {
        const bars = chart('bar', [4], [{ from: 0, to: HALF }]);
        finish.afterDatasetsDraw(bars.chart);
        const own = chart('pie', [4], [{ from: 0, to: HALF }], { plugins: { datalabels: {} } });
        finish.afterDatasetsDraw(own.chart);
        expect([...bars.written, ...own.written]).toEqual([]);
    });
});

describe('the legend', () => {
    const legend = (options?: object, horizontal = true) => ({ options, height: 0, left: 50, fit() { this.height = 20; }, isHorizontal: () => horizontal });
    const heightOf = (options?: object) => {
        const it = legend(options);
        finish.beforeInit({ legend: it } as unknown as Chart);
        it.fit();
        return it.height;
    };

    it('has air under it when it stands over the chart, and only then', () => {
        expect(heightOf()).toBe(32);
        expect(heightOf({ position: 'top' })).toBe(32);
        expect(heightOf({ position: 'bottom' })).toBe(20);
        expect(() => finish.beforeInit({} as Chart)).not.toThrow();
    });

    it('starts where the title does, at the start', () => {
        const leftOf = (options: object, horizontal?: boolean) => {
            const it = legend(options, horizontal);
            finish.afterLayout({ legend: it } as unknown as Chart);
            return it.left;
        };
        expect(leftOf({ align: 'start', labels: { padding: 16 } })).toBe(37);
        expect(leftOf({ align: 'start' })).toBe(50);
        expect(leftOf({ align: 'center', labels: { padding: 16 } })).toBe(50);
        expect(leftOf({ align: 'start', labels: { padding: 16 } }, false)).toBe(50);
    });
});

describe('the tooltip', () => {
    const tooltip = { opacity: 0.5, x: 10, y: 20, width: 100, height: 40, options: { backgroundColor: '#ffffff', cornerRadius: 8 } };

    it('casts its shadow from a box of its own, as faded as it is', () => {
        const { ctx, boxes } = canvas();
        finish.beforeTooltipDraw({ ctx } as unknown as Chart, { tooltip });
        expect(boxes).toEqual([{ box: [10, 20, 100, 40, 8], shadow: 'rgba(0, 0, 0, 0.2)', alpha: 0.5 }]);
    });

    it('casts none when it is not there, or where the canvas has no rounded box', () => {
        const { ctx, boxes } = canvas();
        finish.beforeTooltipDraw({ ctx } as unknown as Chart, { tooltip: { ...tooltip, opacity: 0 } });
        finish.beforeTooltipDraw({ ctx: { ...ctx, roundRect: undefined } } as unknown as Chart, { tooltip });
        expect(boxes).toEqual([]);
    });
});
