import { aparteGlobalConfig, escapeAttr, escapeHtml, renderCodeLanguages, type AparteConfig, type AparteCodeLanguageContext } from '@aparte/core';
import { flat, seriesPalette, watchTheme } from '@aparte/core/drawing';
import { cssFetches, fetchesImage, parsedFetchesImage, type ParsedDiagram } from './shape-data.js';

/**
 * The part of Mermaid this plugin calls. Structural, so this module imports nothing
 * from `mermaid` — a bundle that hands over its own instance carries one copy.
 */
export interface MermaidLike {
    initialize(config: Record<string, unknown>): void;
    parse(text: string, options?: { suppressErrors?: boolean }): Promise<unknown>;
    render(id: string, text: string): Promise<{ svg: string; diagramType?: string }>;
    /**
     * Mermaid's own parser, which reads a diagram without drawing it. When present, the plugin
     * asks it what the source says (a node's picture, an actor's icon) instead of guessing from
     * the text; `mermaid` itself has it. Without it, the plugin refuses on the text.
     */
    mermaidAPI?: { getDiagramFromText(text: string): Promise<ParsedDiagram> };
}

export interface MermaidOptions {
    /**
     * Redraw a diagram while its fence arrives, keeping the last version that parsed
     * (default `true`). `false` draws it once the fence has closed.
     */
    progressive?: boolean;
    /**
     * Mermaid configuration — a `flowchart` curve, `sequence` spacing, `themeVariables`
     * over the ones read from the chat's theme. The plugin keeps the keys that make
     * model-written diagrams safe to draw: `securityLevel` is `'strict'`, HTML labels
     * are off, and a diagram's own `%%{init}%%` cannot change either.
     */
    mermaid?: Record<string, unknown>;
}

/**
 * The fonts a diagram is measured and drawn in. An `<img>` cannot load the page's web
 * fonts, so Mermaid must measure its labels in the fonts the image will actually use,
 * or every box comes out the wrong size.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const SYSTEM_FONTS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
/** The least time between two drawings of a diagram still arriving. */
const PROGRESSIVE_MS = 300;
/**
 * What a diagram still arriving shows before it has a node to draw: a quiet box, not its
 * source scrolling by, and not the empty image Mermaid draws for a header alone.
 */
const PENDING = '<span class="aparte-skeleton aparte-skeleton--rect" aria-hidden="true"></span>';

/*
 * One render at a time on the whole page, whichever chat asks: Mermaid is one object,
 * `initialize` replaces its whole configuration, and a render reads it. A queue per chat
 * let one chat's diagram be drawn with another chat's options and colours.
 */
let queue: Promise<unknown> = Promise.resolve();
let ids = 0;
/** Unique to this copy of the plugin, so two bundles on one page never remove each other's nodes. */
const ID_PREFIX = `aparte-mermaid-${Math.random().toString(36).slice(2, 8)}`;

const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
};

/**
 * Draw diagrams with a Mermaid you provide — the instance, or a function that loads it
 * on the first diagram. The entry point for a bundle that controls what it ships:
 * `@aparte/plugin-mermaid` itself is this, with `() => import('mermaid')`.
 *
 * @returns a disposer that unregisters the renderer and stops watching the theme.
 * @example
 * import mermaid from 'mermaid';
 * import { setupMermaidWith } from '@aparte/plugin-mermaid/core';
 * setupMermaidWith(mermaid);
 */
export function setupMermaidWith(
    mermaid: MermaidLike | (() => Promise<MermaidLike>),
    options: MermaidOptions = {},
    config: AparteConfig = aparteGlobalConfig,
): () => void {
    const load = typeof mermaid === 'function' ? mermaid : () => Promise.resolve(mermaid);
    /*
     * The shadow roots diagrams were drawn in. Neither the page's observer nor a redraw
     * from <body> reaches inside one, so each is watched, and redrawn, on its own.
     */
    const shadows = new Set<ShadowRoot>();
    const redraw = (): void => {
        renderer.epoch++;
        renderCodeLanguages(document.body, { refresh: true, language: 'mermaid' });
        for (const root of shadows) {
            // A widget taken off the page is let go, not drawn again: if it comes back,
            // its next drawing hands its root over once more.
            if (!root.host.isConnected) { shadows.delete(root); continue; }
            for (const child of Array.from(root.children)) renderCodeLanguages(child, { refresh: true, language: 'mermaid' });
        }
    };
    const watch = watchTheme(redraw);
    const renderer = createMermaidRenderer(load, options, (host) => {
        const root = host.getRootNode();
        if (typeof ShadowRoot === 'undefined' || !(root instanceof ShadowRoot) || shadows.has(root)) return;
        for (const old of shadows) if (!old.host.isConnected) shadows.delete(old);
        shadows.add(root);
        watch.add(root);
    });
    const unregister = config.registerCodeLanguageRenderer(renderer);
    return () => { watch.stop(); shadows.clear(); unregister(); };
}

function createMermaidRenderer(load: () => Promise<MermaidLike>, options: MermaidOptions, seen: (host: HTMLElement) => void) {
    const progressive = options.progressive !== false;
    const user = options.mermaid ?? {};
    let instance: Promise<MermaidLike> | undefined;
    /**
     * A diagram still arriving, by the part of the reply it is in — a rebuild replaces its
     * placeholder, never its part: the latest source waiting to be drawn, whether a
     * drawing is running, and the pace of the last one — the next waits as long as it
     * took, and at least `PROGRESSIVE_MS`.
     */
    interface Arriving {
        waiting: { ctx: AparteCodeLanguageContext; answer: (html: string | null) => void } | null;
        running: boolean;
        timer: ReturnType<typeof setTimeout> | undefined;
        at: number;
        took: number;
        /** The source of the diagram this part has started showing, or `null` before its first frame. */
        started: string | null;
    }
    const arriving = new WeakMap<Element, Arriving>();
    const watched = new WeakSet<HTMLImageElement>();

    const stateOf = (host: HTMLElement): Arriving => {
        const part = host.closest('[data-segment-id]') ?? host.closest('pre')?.parentElement ?? host.parentElement ?? host;
        let state = arriving.get(part);
        if (!state) {
            state = { waiting: null, running: false, timer: undefined, at: 0, took: 0, started: null };
            arriving.set(part, state);
        }
        return state;
    };

    const schedule = (state: Arriving): void => {
        if (state.running || state.timer !== undefined || !state.waiting) return;
        const wait = Math.max(0, state.at + Math.max(PROGRESSIVE_MS, state.took) - performance.now());
        state.timer = setTimeout(() => {
            state.timer = undefined;
            const job = state.waiting;
            state.waiting = null;
            if (!job) return;
            state.running = true;
            const started = performance.now();
            void draw(job.ctx).then(job.answer, () => job.answer(null)).finally(() => {
                state.running = false;
                state.at = performance.now();
                state.took = state.at - started;
                schedule(state);
            });
        }, wait);
    };

    const mermaidOf = (): Promise<MermaidLike> => {
        // Not poisoned: a failed load is tried again on the next diagram.
        instance ??= load().catch((error: unknown) => { instance = undefined; throw error; });
        return instance;
    };

    /**
     * Draw `ctx.source` as an image; `null` when it does not parse. A diagram still arriving
     * is drawn up to its last complete line: a line half written (`A[Mod`) does not parse, and
     * drawing only whole statements is what makes each node appear as its line ends.
     */
    const draw = (ctx: AparteCodeLanguageContext): Promise<string | null> => serial(async () => {
        const source = ctx.open ? ctx.source.slice(0, ctx.source.lastIndexOf('\n') + 1) : ctx.source;
        if (!source.trim()) return null;
        // Mermaid draws in the page, and a style a diagram writes (`classDef c mask-image:url(…)`)
        // is fetched there, whatever its type: such a diagram is shown as its source.
        if (cssFetches(source)) return null;
        const m = await mermaidOf();
        // A node's `img:` and an actor's icon are fetched the same way. What Mermaid parsed is
        // asked below; when it cannot be asked, the text is refused on its own.
        const parser = m.mermaidAPI;
        if (!parser && fetchesImage(source)) return null;
        m.initialize(mermaidConfig(user, ctx.host, ctx.source));
        if (!(await m.parse(source, { suppressErrors: true }))) return null;
        if (parser) {
            let parsed: ParsedDiagram;
            try { parsed = await parser.getDiagramFromText(source); } catch { return null; }
            if (parsedFetchesImage(parsed)) return null;
        }
        const id = `${ID_PREFIX}-${++ids}`;
        try {
            const { svg, diagramType } = await m.render(id, source);
            return image(svg, diagramType, ctx.open);
        } finally {
            // Mermaid leaves its scratch and error nodes in <body> when a render fails.
            document.getElementById(id)?.remove();
            document.getElementById(`d${id}`)?.remove();
        }
    });

    const renderer = {
        languages: ['mermaid'] as const,
        lazy: true,
        // A diagram's source is what a reader takes away, to paste into a document or edit.
        card: true,
        epoch: 0,
        /** The colours themselves, not the theme's name: two skins may share one name. */
        cacheKey(ctx: AparteCodeLanguageContext): string {
            seen(ctx.host);
            return `${renderer.epoch}|${colourKey(ctx.host)}`;
        },
        render(ctx: AparteCodeLanguageContext): string | null | Promise<string | null> {
            if (!ctx.display) return null;
            seen(ctx.host);
            const state = stateOf(ctx.host);
            const waiting = state.waiting;
            if (!ctx.open) {
                // The end of the diagram that was arriving: its waiting frame is not drawn.
                // Another diagram of the same part, drawn again, leaves it waiting.
                if (waiting && ctx.source.startsWith(waiting.ctx.source)) {
                    waiting.answer(null);
                    state.waiting = null;
                    state.started = null;
                }
                return draw(ctx).then(
                    (html) => html ?? failed(ctx),
                    () => failed(ctx),
                );
            }
            // A newer source supersedes the one still waiting.
            waiting?.answer(null);
            state.waiting = null;
            if (!progressive) return null;
            // A diagram's first frame: the box it will be drawn in, at once, in place of
            // its source. The frames after it draw what has arrived, and a frame that
            // draws nothing keeps what is shown.
            if (state.started === null || !ctx.source.startsWith(state.started)) {
                state.started = ctx.source;
                return PENDING;
            }
            return new Promise<string | null>((answer) => {
                state.waiting = { ctx, answer };
                schedule(state);
            });
        },
        relabel(drawing: HTMLElement, ctx: AparteCodeLanguageContext): void {
            const locale = ctx.config.getLocale() as Record<string, unknown>;
            const img = drawing.querySelector<HTMLImageElement>('img.aparte-diagram');
            if (img) {
                img.alt = describe(ctx.source) ?? String(locale['diagramAlt'] ?? 'Diagram');
                // A page whose CSP refuses `data:` images shows the source instead. Once per
                // image, and holding the source only: a relabel runs on every locale change.
                if (!watched.has(img)) {
                    watched.add(img);
                    const source = ctx.source;
                    img.addEventListener('error', () => img.replaceWith(errorNode(source)), { once: true });
                }
            }
            const note = drawing.querySelector<HTMLElement>('[data-aparte-diagram-error]');
            if (note) note.textContent = String(locale['diagramError'] ?? 'This diagram could not be drawn.');
        },
    };
    return renderer;
}

/** A diagram wider than its column is drawn smaller, down to this share of its size; past it, it scrolls, since its words would no longer be read. */
const SMALLEST = 0.75;
/** The size of the words in a diagram, in pixels; a title is one step larger. */
const WORDS = 14;
/** One corner for every box, and one weight for its edge. */
const ROUNDED = '.node rect:not(.divider), rect.actor, rect.note, .cluster rect, .section rect.task { rx: 8px; ry: 8px; } .node rect, .node circle, .node polygon, .node path, rect.actor, rect.note, .cluster rect { stroke-width: 1px; }';

/** The configuration every render runs with: the caller's, under the keys the plugin keeps. */
function mermaidConfig(user: Record<string, unknown>, host: HTMLElement, source: string): Record<string, unknown> {
    const palette = paletteOf(host);
    const own = user['themeVariables'] as Record<string, unknown> | undefined;
    // Mermaid makes a pie, a mind map or a Gantt chart out of these three. An app, or a diagram's
    // own `%%{init}%%`, that sets one of them keeps what Mermaid makes of it, untouched.
    const derived = SOURCES.some((name) => own?.[name] !== undefined || source.includes(name));
    const extra = derived ? {} : extraOf(palette as Record<string, string | undefined>);
    const variables: Record<string, unknown> = { ...palette, ...extra, ...own, fontFamily: SYSTEM_FONTS, fontSize: own?.['fontSize'] ?? `${WORDS}px` };
    return {
        ...user,
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        suppressErrorRendering: true,
        theme: 'base',
        fontFamily: SYSTEM_FONTS,
        flowchart: { nodeSpacing: 36, rankSpacing: 36, padding: 12, ...(user['flowchart'] as Record<string, unknown> | undefined), htmlLabels: false },
        // Two sizes, 14 for the words and 16 for a title, whatever the kind of diagram.
        sequence: { actorFontSize: WORDS, messageFontSize: WORDS, noteFontSize: WORDS, ...(user['sequence'] as Record<string, unknown> | undefined) },
        gantt: { fontSize: WORDS, sectionFontSize: WORDS, barHeight: 26, barGap: 6, ...(user['gantt'] as Record<string, unknown> | undefined) },
        themeVariables: variables,
        // With SVG labels, Mermaid's own sheet draws an edge label's background at half
        // opacity, so the edge runs through the words and they read as struck through.
        // Opaque, it is the drawing's own surface (`edgeLabelBackground` is `--aparte-bg`, the
        // colour prose.css puts behind a drawing), and the line stops at the label.
        // A Gantt chart's grid takes the axis's `currentColor`, black in an image, over the
        // `gridColor` it declares; a timeline brightens its events by a fifth, away from the ink
        // their colour was chosen for. Before the app's own rules, which win.
        // Corners of one radius and lines of one weight; the app's own rules come after and win.
        themeCSS: `${ROUNDED}\n${typeof variables['gridColor'] === 'string' && channels(variables['gridColor']) ? `.grid .tick line { stroke: ${variables['gridColor']}; }\n` : ''}${derived ? '' : `.eventWrapper { filter: none; }\n.lineWrapper line { stroke: ${String(palette['lineColor'])}; }\n`}${(user['themeCSS'] as string | undefined) ?? ''}\n.edgeLabel rect { opacity: 1; }`,
        maxTextSize: 50_000,
        maxEdges: 500,
        // A label Mermaid still writes as HTML — an architecture service's `iconText` is one,
        // whatever `htmlLabels` says — goes through Mermaid's DOMPurify with these, and a label
        // is words: no picture, no player, no frame, no style. Without them `<img src=…>` in
        // such a label was put in the page while the diagram was measured, and fetched before
        // the drawing became an image. `style` stays refused, as Mermaid's own default has it.
        dompurifyConfig: {
            FORBID_TAGS: ['style', 'img', 'image', 'picture', 'source', 'video', 'audio', 'track', 'input', 'svg', 'object', 'embed', 'iframe', 'link'],
            FORBID_ATTR: ['src', 'srcset', 'poster', 'background', 'style'],
        },
        // What a diagram's own `%%{init}%%` may not change.
        secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'htmlLabels', 'flowchart', 'themeCSS', 'fontFamily', 'dompurifyConfig'],
    };
}

/**
 * The SVG as an image: no script and no style of it can reach the page.
 *
 * Read by the HTML parser, as Mermaid wrote it: it serialises its SVG as HTML (a no-break
 * space comes out as `&nbsp;`, and its `#hearts;` codes as `&hearts;`), which an XML
 * parser refuses — and a French label, `Étape 1 : début`, then never drew. Anything
 * the parser had to put beside the `<svg>` means it was not one clean SVG.
 */
function image(svg: string, diagramType?: string, arriving = false): string | null {
    const template = document.createElement('template');
    template.innerHTML = svg.trim();
    const root = template.content.firstElementChild;
    if (!root || template.content.children.length !== 1 || root.localName !== 'svg' || root.namespaceURI !== SVG_NS
        || root.getElementsByTagName('foreignObject').length > 0) return null;
    const box = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
    const width = Math.ceil(box[2] ?? 0);
    const height = Math.ceil(box[3] ?? 0);
    if (!(width > 0 && height > 0)) return null;
    // A diagram still arriving with nothing to draw yet — a header, a title — comes out as
    // an empty box: shown, it would replace what is on screen with nothing.
    if (arriving && !drawsSomething(root)) return null;
    root.setAttribute('width', String(width));
    root.setAttribute('height', String(height));
    root.removeAttribute('style');
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
    const type = diagramType ? ` data-diagram-type="${escapeHtml(diagramType)}"` : '';
    return `<img class="aparte-diagram" src="${escapeAttr(src)}" width="${escapeAttr(String(width))}" height="${escapeAttr(String(height))}" alt=""${type} decoding="async" draggable="false" style="min-inline-size: ${escapeAttr(String(Math.round(width * SMALLEST)))}px">`;
}

/** Whether an SVG paints anything beyond its definitions: a header alone draws no shape. */
function drawsSomething(root: Element): boolean {
    for (const el of Array.from(root.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text, image, use'))) {
        if (!el.closest('defs, marker, symbol, clipPath, mask, pattern')) return true;
    }
    return false;
}

/** The note and the source, for a diagram that does not parse. Its text is set by `relabel`. */
function failed(ctx: AparteCodeLanguageContext): string {
    return `<span class="aparte-code-error" role="note" data-aparte-diagram-error></span><pre class="aparte-code-error">${escapeHtml(ctx.source)}</pre>`;
}

function errorNode(source: string): Node {
    const pre = document.createElement('pre');
    pre.className = 'aparte-code-error';
    pre.textContent = source;
    return pre;
}

/** The title or description a diagram gives itself for assistive technology, if any. */
function describe(source: string): string | undefined {
    return /^\s*accTitle\s*:\s*(.+)$/m.exec(source)?.[1]?.trim()
        ?? /^\s*accDescr\s*:\s*(.+)$/m.exec(source)?.[1]?.trim();
}

/** Which theme the chat around `host` is in: its own attribute, else the system's. */
function themeOf(host: HTMLElement): string {
    const attr = host.closest('[data-aparte-theme]')?.getAttribute('data-aparte-theme');
    if (attr) return attr;
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** The tokens a diagram is coloured from, with the colour each falls back to. */
const TOKENS = {
    bg: ['--aparte-bg', '#ffffff'],
    text: ['--aparte-text', '#1a1a1a'],
    muted: ['--aparte-text-muted', '#666666'],
    border: ['--aparte-border', '#d0d0d0'],
    surface: ['--aparte-surface-1', '#fafafa'],
    primary: ['--aparte-primary', '#3b5bdb'],
    error: ['--aparte-error', '#cf222e'],
} as const;

/** The variables Mermaid makes the others from. */
const SOURCES = ['primaryColor', 'secondaryColor', 'tertiaryColor'] as const;

/** What Mermaid would otherwise make of the chat's surfaces: black on near-black in a dark chat, since it darkens them by 75 points. */
function extraOf(palette: Record<string, string | undefined>): Record<string, unknown> {
    const { background: ground, textColor: ink, border, mainBkg: paper, brand, error, muted } = palette;
    if (!ground || !ink || !border || !paper || !brand || !error || !muted) return {};
    // What is written on a colour is the page showing through it, so each colour is taken as far
    // towards the ink as it needs for that to read.
    const under = (colour: string): string => readable(colour, ground, ink);
    return {
        // The seam between two slices is the page showing through; Mermaid's own is black.
        pieStrokeColor: ground,
        pieOuterStrokeColor: ground,
        pieOpacity: '1',
        pieSectionTextColor: ground,
        pieTitleTextSize: '16px',
        pieSectionTextSize: `${WORDS}px`,
        pieLegendTextSize: `${WORDS}px`,
        // A Gantt chart: Mermaid's own are `lightgrey` (under pale letters in a dark chat),
        // pure `red`, `navy`, and white bands.
        sectionBkgColor: paper,
        altSectionBkgColor: ground,
        sectionBkgColor2: paper,
        excludeBkgColor: paper,
        gridColor: border,
        vertLineColor: muted,
        todayLineColor: error,
        ...Object.fromEntries((['task', 'activeTask', 'doneTask', 'crit'] as const).flatMap((task) => {
            const colour = under({ task: seriesPalette(brand, dark(ground))[1] ?? brand, activeTask: brand, doneTask: muted, crit: error }[task]);
            return [[`${task}BkgColor`, colour], [`${task}BorderColor`, colour]];
        })),
        taskTextColor: ground,
        taskTextLightColor: ground,
        taskTextDarkColor: ground,
        taskTextOutsideColor: ink,
        taskTextClickableColor: ground,
        // The rule under a timeline's event, and what a git graph highlights.
        ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`cScaleInv${i}`, muted])),
        ...series(ground, seriesPalette(brand, dark(ground)).map(under)),
    };
}

const dark = (ground: string): boolean => luminance(ground) < 0.5;

/** `colour`, moved towards `ink` until `ground` reads on it; as it is when a colour cannot be read. */
function readable(colour: string, ground: string, ink: string): string {
    let share = 1;
    while (share > 0.15 && (contrast(mix(colour, ink, share), ground) ?? 9) < 4.6) share -= 0.05;
    return mix(colour, ink, share);
}

/** The colours of the slices, the branches and the columns, in the order the chart plugins draw their series. */
function series(ground: string, colours: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (let i = 0; i < 12; i++) {
        const colour = colours[i % colours.length]!;
        Object.assign(out, { [`pie${i + 1}`]: colour, [`cScale${i}`]: colour, [`cScalePeer${i}`]: colour, [`cScaleLabel${i}`]: ground });
        if (i < 8) Object.assign(out, { [`git${i}`]: colour, [`gitBranchLabel${i}`]: ground });
    }
    return out;
}

/**
 * What a diagram's colours depend on at `host`: the theme, the colour scheme, and the
 * tokens as declared there. Cheap — one style read, no probe — since the engine asks it
 * on every pass; two skins with the same theme name still differ in their tokens.
 */
function colourKey(host: HTMLElement): string {
    const theme = themeOf(host);
    if (typeof getComputedStyle !== 'function') return theme;
    const style = getComputedStyle(host);
    return [theme, style.colorScheme, ...Object.values(TOKENS).map(([token]) => style.getPropertyValue(token).trim())].join('|');
}

/**
 * The chat's colours as Mermaid can read them. A token may be see-through, a `color-mix()` or an
 * `oklch()`, which Mermaid's colour library cannot parse, so each is resolved by the browser — a
 * probe's computed colour — and painted flat on the page's.
 */
function paletteOf(host: HTMLElement): Record<string, unknown> {
    if (typeof getComputedStyle !== 'function') return {};
    const probe = document.createElement('span');
    probe.style.display = 'none';
    // Beside the source, never in it: an incremental provider may still be writing there.
    (host.parentElement ?? document.body).appendChild(probe);
    const read = ([token, fallback]: readonly [string, string], ground: string): string => {
        probe.style.color = `var(${token}, ${fallback})`;
        return flat(getComputedStyle(probe).color || fallback, ground);
    };
    try {
        const bg = read(TOKENS.bg, '#ffffff');
        const text = read(TOKENS.text, bg);
        const muted = read(TOKENS.muted, bg);
        const border = read(TOKENS.border, bg);
        const paper = read(TOKENS.surface, bg);
        const brand = read(TOKENS.primary, bg);
        const error = read(TOKENS.error, bg);
        // The edge of a box is what makes it one: twice as strong as the chat's lines.
        const edge = mix(text, paper, 0.5);
        return {
            darkMode: dark(bg),
            background: bg,
            primaryColor: paper,
            primaryTextColor: text,
            primaryBorderColor: edge,
            secondaryColor: paper,
            tertiaryColor: paper,
            mainBkg: paper,
            nodeBorder: edge,
            clusterBkg: mix(text, bg, 0.045),
            clusterBorder: border,
            lineColor: muted,
            textColor: text,
            titleColor: text,
            edgeLabelBackground: bg,
            noteBkgColor: mix(brand, bg, 0.12),
            noteTextColor: text,
            noteBorderColor: mix(brand, bg, 0.4),
            actorBkg: paper,
            actorBorder: edge,
            actorTextColor: text,
            signalColor: muted,
            signalTextColor: text,
            error,
            muted,
            border,
            brand,
        };
    } finally {
        probe.remove();
    }
}

/** `share` of `color` over `ground`; `ground` when either cannot be read. A see-through colour counts for what it covers. */
function mix(color: string, ground: string, share: number): string {
    const [top, under] = [channels(color), channels(ground)];
    if (!top || !under) return ground;
    const part = share * top[3]!;
    return `#${[0, 1, 2].map((i) => Math.round(top[i]! * part + under[i]! * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
}

/** Red, green and blue (0–255) and opacity (0–1) of what a canvas gives back: `#rrggbb`, or `rgba()` for a see-through colour. */
function channels(color: string): number[] | null {
    if (/^#[0-9a-f]{6}$/i.test(color)) return [...[1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), 1];
    const parts = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)[\s,/]*([\d.]+)?\s*\)$/.exec(color);
    return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3]), parts[4] === undefined ? 1 : Number(parts[4])] : null;
}

function luminance(color: string): number {
    const rgb = channels(color);
    return rgb ? (0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!) / 255 : 1;
}

/** WCAG's contrast ratio between two colours; `null` when either cannot be read. */
function contrast(a: string, b: string): number | null {
    const [x, y] = [a, b].map((color) => {
        const linear = channels(color)?.slice(0, 3).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return linear ? 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]! : null;
    });
    return x == null || y == null ? null : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
