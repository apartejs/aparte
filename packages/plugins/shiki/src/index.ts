import { aparteGlobalConfig , type AparteConfig} from '@aparte/core';
import { createBundledHighlighter, type HighlighterGeneric } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';
import { bundledThemes } from 'shiki/themes';
import type { BundledLanguage, BundledTheme } from 'shiki';
import { regexTarget } from './regex-target.js';

/**
 * shiki's full bundle — every grammar and theme, each loaded on demand — on the JavaScript
 * regex engine rather than the WebAssembly one `shiki` itself is built with. Not importing
 * `shiki` is the point: its bundle references the Oniguruma WebAssembly module, so a bundler
 * emits it (a chunk of base64 code) whatever engine is passed at run time. A page whose CSP
 * has no `'wasm-unsafe-eval'` refuses to run it, and security software can flag that chunk as
 * an obfuscated script and remove it: either way no code was coloured anywhere.
 *
 * The JavaScript engine compiles every pattern of the 235 bundled grammars and colours them as
 * Oniguruma does, in a runtime with the RegExp `v` flag (Chrome 112, Firefox 116, Safari 17,
 * Node 20). `forgiving` covers an older one: six grammars (Haskell and Julia among them) lose
 * the few patterns it cannot express there, rather than the whole block.
 */
const createHighlighter = createBundledHighlighter<BundledLanguage, BundledTheme>({
    langs: bundledLanguages,
    themes: bundledThemes,
    engine: () => createJavaScriptRegexEngine({ forgiving: true, target: regexTarget() }),
});

type Highlighter = HighlighterGeneric<BundledLanguage, BundledTheme>;

/** Light code in a light chat, dark in a dark one. The `/core` entry has no such default: its highlighter is yours, and may not carry these. */
const DEFAULT_THEMES: ShikiThemePair = { light: 'github-light-high-contrast', dark: 'github-dark-default' };

export interface ShikiProviderOptions {
    /**
     * Theme to render with — a bundled theme name (e.g. `'github-dark'`) or a loaded
     * custom theme name — or a `{ light, dark }` pair of them, which follows core's
     * `[data-aparte-theme="dark"]` switch. Default: `'github-light-high-contrast'` and
     * `'github-dark-default'`, whose every colour keeps 4.5:1 on the chat's code background.
     */
    theme?: BundledTheme | string | ShikiThemePair;
}

import { PLAINTEXT, renderOptions, ensureThemePairStyles, shareCodeBackground, type ShikiThemePair } from './core.js';

export { setupShikiProviderFromHighlighter } from './core.js';
export type { ShikiCoreProviderOptions, ShikiHighlighterLike, ShikiThemePair, ShikiRenderOptions } from './core.js';

/**
 * Register [shiki](https://shiki.style) as aparté's syntax-highlight provider.
 *
 * Backed by a **single, lazily-created** `createHighlighter` instance: the
 * highlighter is built once on first use with only the requested theme, and each
 * language grammar is loaded on demand and cached. This is deliberately NOT the
 * `codeToHtml` shorthand, which can re-initialise a highlighter per call — the
 * cost we control here is why the plugin exists.
 *
 * **Bundle note — runtime cost and distribution cost are not the same thing.**
 * At runtime nothing is eager: a grammar is fetched the first time a language is
 * seen, so you only *execute* what you render. But this entry imports shiki's map
 * of every known language to a dynamic import, so your bundler
 * **emits one chunk per grammar** — measured on a build whose only import was this
 * function: **301 files, 10 MB** unminified (`emacs-lisp` alone is 780 kB). Restricting the
 * language list would not help; a static import is a static import.
 *
 * If the size of what you ship matters — an app delivered by `npx`, a desktop
 * bundle — use {@link setupShikiProviderFromHighlighter} from
 * `@aparte/plugin-shiki/core` and build the highlighter yourself: same plugin,
 * same behaviour, **1 file / 560 kB** for three grammars.
 *
 * Framework-agnostic — vanilla, no framework imports. Call once at startup.
 */
export async function setupShikiProvider(options: ShikiProviderOptions = {}, config: AparteConfig = aparteGlobalConfig): Promise<void> {
    const theme = options.theme ?? DEFAULT_THEMES;
    const themes = (typeof theme === 'string' ? [theme] : [theme.light, theme.dark]) as BundledTheme[];
    if (typeof theme !== 'string') ensureThemePairStyles();

    let highlighter: Highlighter | null = null;
    let creating: Promise<Highlighter> | null = null;
    const loadedLangs = new Set<string>();
    const unloadable = new Set<string>();

    const getHighlighter = (): Promise<Highlighter> => {
        if (highlighter) return Promise.resolve(highlighter);
        // De-dupe concurrent first calls so we only ever create one instance.
        if (!creating) {
            creating = createHighlighter({ themes, langs: [] })
                .then((h) => {
                    highlighter = h;
                    shareCodeBackground(h, theme);
                    return h;
                })
                .catch((err) => {
                    // A transient failure (network/CSP on the dynamic theme import)
                    // must NOT poison the singleton: clear the
                    // cached promise so the next code block retries creation instead
                    // of re-returning a permanently-rejected promise. Re-throw so this
                    // block still degrades to plaintext via the provider's caller.
                    creating = null;
                    throw err;
                });
        }
        return creating;
    };

    config.setHighlightProvider(async (code, lang) => {
        const hl = await getHighlighter();
        let language = (lang || 'text').toLowerCase();

        if (!PLAINTEXT.has(language) && !loadedLangs.has(language)) {
            try {
                await hl.loadLanguage(language as BundledLanguage);
                loadedLangs.add(language);
            } catch (error) {
                // A language shiki does not know renders as plain text, as it always has. One
                // it does know whose grammar would not load (its chunk blocked, not served) is
                // said once: every block in it would otherwise lose its colours without a word.
                if (Object.hasOwn(bundledLanguages, language) && !unloadable.has(language)) {
                    unloadable.add(language);
                    console.error(`[aparte] shiki could not load the grammar for "${language}"; its code renders as plain text:`, error);
                }
                language = 'text';
            }
        }

        return hl.codeToHtml(code, renderOptions(theme, language));
    });
}
