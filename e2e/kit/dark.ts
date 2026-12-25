/**
 * The light and dark switch of a kit app. `?dark` says how it starts, and the class `dark` of the page what somebody chose
 * since: an app says it to its library in the library's own words, once more each time.
 */
export function followDark(say: (dark: boolean) => void): () => void {
    const page = document.documentElement, now = (): void => say(page.classList.contains('dark'));
    page.classList.toggle('dark', page.classList.contains('dark') || new URLSearchParams(location.search).has('dark'));
    const seen = new MutationObserver(now);
    seen.observe(page, { attributeFilter: ['class'] });
    now();
    return () => seen.disconnect();
}
