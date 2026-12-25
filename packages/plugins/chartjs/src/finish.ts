/**
 * What the chat's look asks of a chart and Chart.js has no option for: air under the legend, the
 * figure in a slice, and a tooltip that floats.
 */
import { inkOn } from './palette.js';

type Ctx = CanvasRenderingContext2D;
interface Legend { options?: { position?: string; align?: string; labels?: { padding?: number } }; height: number; left: number; fit(): void; isHorizontal?(): boolean }
interface Arc {
    options: { backgroundColor?: unknown };
    getProps(names: string[]): { x: number; y: number; startAngle: number; endAngle: number; innerRadius: number; outerRadius: number };
}
interface Drawn {
    ctx: Ctx;
    legend?: Legend;
    options: { locale?: string; font?: { family?: string }; plugins?: Record<string, unknown> };
    config: { type?: string };
    data: { datasets: { data: unknown[] }[] };
    getDatasetMeta(index: number): { type: string; hidden?: boolean; data: Arc[] };
    getDataVisibility(index: number): boolean;
    isDatasetVisible(index: number): boolean;
}

interface Tooltip { opacity: number; x: number; y: number; width: number; height: number; options: { backgroundColor: string; cornerRadius: unknown } }

/** Between a legend and the chart under it. */
const LEGEND_AIR = 12;
/** How far the dot of a name is drawn past the box Chart.js gives it. */
const DOT_OVERHANG = 3;
const FIGURE = 12;

export const finish = {
    id: 'aparte-finish',

    beforeInit(chart: Drawn): void {
        const legend = chart.legend;
        if (!legend || (legend.options?.position ?? 'top') !== 'top') return;
        const { fit } = legend;
        legend.fit = function (this: Legend): void {
            fit.call(this);
            this.height += LEGEND_AIR;
        };
    },

    /** A legend at the start starts where the title does: Chart.js indents it by the air between two of its names. */
    afterLayout({ legend }: Drawn): void {
        if (legend?.options?.align === 'start' && legend.isHorizontal?.()) legend.left -= Math.max(0, (legend.options.labels?.padding ?? 0) - DOT_OVERHANG);
    },

    /** The figure of each slice wide enough to hold it. A chart with a labels plugin of its own keeps that one alone. */
    afterDatasetsDraw(chart: Drawn): void {
        if (chart.options.plugins?.['datalabels'] !== undefined) return;
        const { ctx } = chart;
        const format = new Intl.NumberFormat(chart.options.locale);
        chart.data.datasets.forEach((dataset, d) => {
            const meta = chart.getDatasetMeta(d);
            if ((meta.type !== 'pie' && meta.type !== 'doughnut') || !chart.isDatasetVisible(d)) return;
            ctx.save();
            ctx.font = `500 ${FIGURE}px ${chart.options.font?.family ?? 'system-ui, sans-serif'}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            meta.data.forEach((arc, i) => {
                const value = dataset.data[i];
                if (typeof value !== 'number' || !chart.getDataVisibility(i)) return;
                const { x, y, startAngle, endAngle, innerRadius, outerRadius } = arc.getProps(['x', 'y', 'startAngle', 'endAngle', 'innerRadius', 'outerRadius']);
                const text = format.format(value);
                const turn = endAngle - startAngle;
                // In a full pie nearer the edge, where a slice is wider.
                const reach = innerRadius > 0 ? (innerRadius + outerRadius) / 2 : outerRadius * 0.66;
                const chord = turn >= Math.PI ? 2 * reach : 2 * reach * Math.sin(turn / 2);
                if (chord < ctx.measureText(text).width + 10 || outerRadius - innerRadius < FIGURE * 1.8) return;
                ctx.fillStyle = inkOn(String(arc.options.backgroundColor));
                ctx.fillText(text, x + Math.cos(startAngle + turn / 2) * reach, y + Math.sin(startAngle + turn / 2) * reach);
            });
            ctx.restore();
        });
    },

    /** Its shadow, under a box of its own: cast by Chart.js' drawing, each letter in it would have one too. */
    beforeTooltipDraw({ ctx }: Drawn, { tooltip }: { tooltip: Tooltip }): void {
        if (!(tooltip.opacity > 0) || typeof ctx.roundRect !== 'function') return;
        ctx.save();
        ctx.globalAlpha = Math.min(1, tooltip.opacity);
        ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 8;
        ctx.fillStyle = tooltip.options.backgroundColor;
        ctx.beginPath();
        ctx.roundRect(tooltip.x, tooltip.y, tooltip.width, tooltip.height, Number(tooltip.options.cornerRadius) || 0);
        ctx.fill();
        ctx.restore();
    },
};
