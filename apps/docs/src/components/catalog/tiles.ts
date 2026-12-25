/**
 * What a tile of the catalogue frames: the component, not the page it was drawn on. A demo is laid out in a window of its
 * own, then its frame is moved and scaled so the subject sits in the middle of the tile: `data-focus` when the page names
 * it, or else everything the demo paints.
 */
type Box = { left: number; top: number; right: number; bottom: number };
const MARGIN = 18;
/** Never larger than a little over its own size, and never so small that its words stop being words, unless its page asks for all of it. */
const LARGEST = 1.3, SMALLEST = 0.62;

const REPLACED = 'img, svg, canvas, video, input, select, textarea, progress, meter';
/** The part of a box that no ancestor clips. */
function seen(el: Element, box: Box, view: Window): Box | null {
    let { left, top, right, bottom } = box;
    for (let at: Element | null = el; at && at !== el.ownerDocument.body; at = at.parentElement) {
        const style = view.getComputedStyle(at);
        if (style.visibility === 'hidden' || style.opacity === '0' || style.display === 'none') return null;
        if (at === el || style.overflow === 'visible') continue;
        const clip = at.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, clip.left), Math.max(top, clip.top), Math.min(right, clip.right), Math.min(bottom, clip.bottom)];
    }
    return right - left > 1.5 && bottom - top > 1.5 ? { left, top, right, bottom } : null;
}
/** Everything drawn: words, pictures and controls, and the boxes that have an edge or a ground of their own. */
function painted(doc: Document, view: Window): Box[] {
    const boxes: Box[] = [], range = doc.createRange(), ground = view.getComputedStyle(doc.body).backgroundColor;
    for (const el of [doc.body, ...doc.body.querySelectorAll('*')]) {
        const style = view.getComputedStyle(el);
        const drawn = el.matches(REPLACED) || style.boxShadow !== 'none' || ![ground, 'rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor) || (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none');
        if (drawn) { const box = seen(el, el.getBoundingClientRect(), view); if (box) boxes.push(box); }
        for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) continue;
            range.selectNodeContents(node);
            const box = seen(el, range.getBoundingClientRect(), view);
            if (box) boxes.push(box);
        }
    }
    return boxes;
}

function place(frame: HTMLIFrameElement): void {
    const doc = frame.contentDocument, view = frame.contentWindow, tile = frame.parentElement;
    if (!doc?.body || !view || !tile?.clientWidth) return;
    const subject = frame.dataset.focus ? [...doc.querySelectorAll(frame.dataset.focus)].map((el) => el.getBoundingClientRect()).find((box) => box.width && box.height) : undefined;
    const boxes = subject ? [subject] : painted(doc, view);
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((b) => b.left)), top = Math.min(...boxes.map((b) => b.top));
    const width = Math.max(...boxes.map((b) => b.right)) - left, height = Math.max(...boxes.map((b) => b.bottom)) - top;
    const [W, H] = [tile.clientWidth, tile.clientHeight];
    // Its subject is not there yet: the whole demo, since what brings it (a message it sends itself) waits to be on screen.
    const show = frame.dataset.focus && !subject ? 'whole' : frame.dataset.show ?? 'start';
    const scale = Math.max(show === 'whole' ? 0 : SMALLEST, Math.min(LARGEST, (W - 2 * MARGIN) / width, (H - 2 * MARGIN) / height));
    const fits = (size: number, room: number): boolean => size * scale <= room - 2 * MARGIN + 1;
    const x = width * scale <= W ? (W - width * scale) / 2 : MARGIN;
    const y = fits(height, H) ? (H - height * scale) / 2 : show === 'end' ? H - MARGIN - height * scale : MARGIN;
    frame.toggleAttribute('data-past', !fits(height, H) && show === 'start');
    const transform = `translate(${(x - left * scale).toFixed(1)}px, ${(y - top * scale).toFixed(1)}px) scale(${scale.toFixed(3)})`;
    if (frame.style.transform !== transform) frame.style.transform = transform;
    // What is above the subject stays out of the picture; the room around it is for its shadow.
    frame.style.clipPath = subject ? `inset(${Math.max(0, top - 3).toFixed(0)}px 0 0 ${Math.max(0, left - 24).toFixed(0)}px)` : '';
}

const byWindow = new Map<Window | null, HTMLIFrameElement>();
const later = new Map<HTMLIFrameElement, number>();
const again = (frame: HTMLIFrameElement): void => {
    cancelAnimationFrame(later.get(frame) ?? 0);
    later.set(frame, requestAnimationFrame(() => place(frame)));
};
const ready = (frame: HTMLIFrameElement): void => {
    const doc = frame.contentDocument;
    if (!doc || doc.URL === 'about:blank') return;
    byWindow.set(frame.contentWindow, frame);
    again(frame);
    // A face that arrives late moves the words and not the height the demo says.
    void doc.fonts.ready.then(() => again(frame));
    if (frame.dataset.press) doc.querySelector<HTMLElement>(frame.dataset.press)?.click();
};
for (const frame of document.querySelectorAll<HTMLIFrameElement>('.catalogue-tile__frame iframe')) {
    frame.addEventListener('load', () => ready(frame));
    new ResizeObserver(() => again(frame)).observe(frame.parentElement!);
    if (frame.contentDocument?.readyState === 'complete') ready(frame);
}
// The document of a demo says its height each time something in it moves (PreviewDocument.astro).
addEventListener('message', (event) => {
    const frame = event.data?.apartePreviewHeight ? byWindow.get(event.source as Window | null) : undefined;
    if (frame) again(frame);
});

export {};
