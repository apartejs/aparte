/**
 * `@aparte/core/drawing`: what a drawing reads of the chat's look.
 *
 * A chart or a diagram has colours of its own, which no stylesheet changes under it: its renderer
 * reads them once, and has to be told when they change. Nothing here defines an element or loads
 * another file of core, so a renderer takes it for what it weighs.
 *
 * @packageDocumentation
 */

/** What changes the colours a chat is drawn in: its light or dark, and its skin. */
const LOOK = ['data-aparte-theme', 'data-aparte-skin'];

/**
 * Call `changed` when the look of the chat may have: `data-aparte-theme` or `data-aparte-skin`, on
 * the page or on any element of it, and the system's colour scheme.
 *
 * ```ts
 * const watch = watchTheme(() => { for (const chart of charts) redraw(chart); });
 * const root = element.getRootNode();
 * if (root instanceof ShadowRoot) watch.add(root);   // the page's observer does not see inside
 * // when the last chart is gone
 * watch.stop();
 * ```
 *
 * The colours may be the same after as before: compare what you read, and draw again if it moved.
 */
export function watchTheme(changed: () => void): { add: (root: ShadowRoot) => void; stop: () => void } {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return { add: () => {}, stop: () => {} };
    const observer = new MutationObserver(changed);
    const options: MutationObserverInit = { attributes: true, subtree: true, attributeFilter: LOOK };
    observer.observe(document.documentElement, options);
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    media?.addEventListener?.('change', changed);
    return {
        add: (root) => observer.observe(root, options),
        stop: () => { observer.disconnect(); media?.removeEventListener?.('change', changed); },
    };
}
