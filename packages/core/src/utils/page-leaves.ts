/** What a page has and Node, a worker or a phone has not, read without its library. */
interface Page {
    addEventListener?(type: 'pagehide', run: () => void): void;
    removeEventListener?(type: 'pagehide', run: () => void): void;
    readonly document?: {
        readonly visibilityState: string;
        addEventListener(type: 'visibilitychange', run: () => void): void;
        removeEventListener(type: 'visibilitychange', run: () => void): void;
    };
}

/**
 * Run `run` when the page is hidden (a tab switched, a phone locked: the system may kill it there)
 * and when it closes. Returns what stops it. Nothing happens where there is no page.
 */
export function onPageLeaves(run: () => void): () => void {
    const page = globalThis as unknown as Page;
    const { document } = page;
    if (typeof page.addEventListener !== 'function' || !document) return () => { /* nothing was asked */ };
    const hidden = (): void => { if (document.visibilityState === 'hidden') run(); };
    page.addEventListener('pagehide', run);
    document.addEventListener('visibilitychange', hidden);
    return () => {
        page.removeEventListener?.('pagehide', run);
        document.removeEventListener('visibilitychange', hidden);
    };
}
