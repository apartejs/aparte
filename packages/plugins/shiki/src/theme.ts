import { createCssVariablesTheme } from 'shiki/core';

/** The name `aparteCodeTheme` has in a highlighter. */
export const APARTE_THEME = 'aparte';

/**
 * Code in the colours of the chat around it, light and dark: every colour is a `--aparte-code-token-*`
 * variable, and the background is `--aparte-code-bg`. {@link setupShikiProvider} uses it when no theme
 * is given; a highlighter you build takes it like any other theme.
 *
 * ```ts
 * import { aparteCodeTheme, setupShikiProviderFromHighlighter } from '@aparte/plugin-shiki/core';
 *
 * const highlighter = await createHighlighterCore({ themes: [aparteCodeTheme], langs: [ts], engine });
 * setupShikiProviderFromHighlighter(highlighter, { theme: 'aparte' });
 * ```
 *
 * The variables are `--aparte-code-token-` followed by `keyword`, `string`, `string-expression`,
 * `constant`, `function`, `link`, `parameter`, `punctuation`, `comment`, `inserted`, `deleted` and
 * `changed`; `foreground`, straight after `--aparte-code-`, is the ink of the rest.
 */
export const aparteCodeTheme = /* @__PURE__ */ theme();

function theme(): ReturnType<typeof createCssVariablesTheme> {
    const text = 'var(--aparte-text)';
    const muted = 'var(--aparte-text-muted)';
    const made = createCssVariablesTheme({
        name: APARTE_THEME,
        variablePrefix: '--aparte-code-',
        // What is not a colour of its own is the chat's ink, wherever the block is.
        variableDefaults: {
            foreground: text, 'token-parameter': text, 'token-punctuation': muted, 'token-comment': muted,
            'token-inserted': 'var(--aparte-success-ink)', 'token-deleted': 'var(--aparte-error-ink)', 'token-changed': muted,
        },
    });
    return { ...made, colors: { ...made.colors, 'editor.foreground': `var(--aparte-code-foreground, ${text})`, 'editor.background': 'var(--aparte-code-bg)' } };
}

const STYLE_ID = 'aparte-shiki-code-theme';

/** The two or three colours code has of its own, for a light ground and for a dark one. */
const inks = (keyword: string, string: string, name: string): string =>
    `--aparte-code-token-keyword:${keyword};--aparte-code-token-string:${string};--aparte-code-token-string-expression:${string};`
    + `--aparte-code-token-constant:${name};--aparte-code-token-function:${name};--aparte-code-token-link:${name}`;

/**
 * The values of {@link aparteCodeTheme}, added to the document once, on the conditions core's own
 * palette follows: the nearest `data-aparte-theme`, else what the system asks. No weight, so what an
 * app or a skin writes replaces them.
 */
export function ensureCodeThemeStyles(): void {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    const light = inks('#7a4bb0', '#7a4d08', '#2f6473');
    const dark = inks('#c3a5ea', '#e4b160', '#8fc4d1');
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `:where(:root){${light}}`
        + `@media (prefers-color-scheme: dark){:where(:root:not([data-aparte-theme])){${dark}}}`
        + `:where([data-aparte-theme="light"]){${light}}`
        + `:where([data-aparte-theme="dark"]){${dark}}`;
    // First in the head: a sheet of the app's own, weightless too, still comes after.
    document.head.prepend(style);
}
