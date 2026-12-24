/**
 * Say a developer message whose words are fetched when there is something to say.
 *
 * Nobody writes a call to this. The sources say `console.warn('…')`, and the build turns the long
 * ones into a number, with their words in `later/words.js` (`scripts/words.mjs`). What a sentence
 * names is read now: by the time the words are here, it may have changed.
 */
export function say(n: number, holes: readonly unknown[], ...rest: unknown[]): void {
    const named = holes.map(String);
    void import('./words.js')
        .then(({ words }) => words[n]!.map((part, i) => part + (named[i] ?? '')).join(''))
        .catch(() => `[aparte] message ${n}, whose text did not load${named.length ? `: ${named.join(', ')}` : ''}`)
        .then((text) => { console.warn(text, ...rest); });
}
