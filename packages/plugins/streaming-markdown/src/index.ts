import { aparteGlobalConfig, escapeAttr, isSafeUrl, type AparteConfig } from '@aparte/core';
import { parser, parser_write, parser_end, default_renderer, HREF, SRC, LANG, UNCLOSED, EQUATION_BLOCK, EQUATION_INLINE } from '@paulrichez/streaming-markdown';

/** What core's code-language engine reads as a formula still arriving. */
const OPEN = 'data-aparte-open';

/*
 * The leading run of a fence's info string that may become a language name.
 *
 * `smd` maps its LANG attribute to `class` and hands the info string over
 * VERBATIM — everything after the three backticks up to the newline, spaces
 * included. So a legal fence dressed model text in core's own recipes
 * (```aparte-approval-option aparte-btn aparte-btn--solid), which is the forgery
 * core's sanitizer comment was written for, and a `position: fixed` one
 * (`.aparte-select-dropdown`, `.aparte-sidebar__scrim`) repainted the page around
 * the chat.
 *
 * Truncated rather than filtered: the first character a language name cannot hold
 * ends the token, so `py<script>` is `py` and never `pyscript`. `+`, `#` and `.`
 * stay because `c++`, `f#` and `asp.net` are languages a highlighter knows. Spelled
 * as the TAIL to remove, so the token is one expression with no branch to miss.
 */
const LANG_TAIL = /[^A-Za-z0-9_+#.-].*$/s;

/**
 * A formula that holds nothing but a number is a reference in brackets — `\[1\]`,
 * `\(2\)` — as `@aparte/plugin-marked` reads it, so it is written back as one.
 */
function asReference(text: string, display: boolean): string | null {
    if (!/^\s*\d+(?:[.,]\d+)?\s*$/.test(text)) return null;
    return display ? `[${text.trim()}]` : `(${text.trim()})`;
}

/**
 * Register `@paulrichez/streaming-markdown` as aparté's incremental (streaming) Markdown
 * renderer.
 *
 * Once registered, the chat bubble feeds each streamed token chunk to a
 * persistent incremental parser that parses only the new text and APPENDS DOM
 * nodes — O(n) over the whole message, with no per-token re-parse or
 * `innerHTML` rebuild. Finished and restored messages are formatted by it too, and read the
 * same; a one-shot provider (`@aparte/plugin-marked`), if one is registered, formats those instead.
 *
 * Framework-agnostic — vanilla DOM, no framework imports.
 *
 * **Security**: the streaming path writes DOM nodes directly and therefore
 * bypasses the one-shot `aparteGlobalConfig.sanitizeHtml`. To keep the same URL policy
 * live (an attacker-controlled `[x](javascript:…)` streamed token would produce
 * a clickable `javascript:` link before the final re-render sanitises it), the
 * renderer's `set_attr` is wrapped to drop any `href` whose scheme fails
 * {@link isSafeUrl}, and to give every other one the `target` and `rel` the config's
 * link target decides (`config.decideLink`) as the one-shot path does — by default a
 * new tab (`target="_blank" rel="noopener noreferrer"`) for every link but `#…`,
 * `mailto:`, `tel:` and `sms:`, same-site ones included. A link is clickable from
 * the moment it streams in, and one followed in place replaces the page the chat
 * lives in. A picture's `src` is never set on the parser's
 * node: setting it is the request, so the node is replaced by what
 * `config.sanitizeHtml` makes of the picture, image policy included
 * (`setImagePolicy`) — while the reply streams, not only once it settles. The
 * one-shot re-render at `end()` remains the full-fidelity re-sanitisation.
 *
 * Call once at application startup.
 */
export function setupStreamingMarkdownProvider(config: AparteConfig = aparteGlobalConfig): void {
    config.setStreamingMarkdownProvider((target: HTMLElement) => {
        const renderer = default_renderer(target);
        const originalSetAttr = renderer.set_attr;
        /*
         * A picture's address is a request the moment it is set — on a node already in the
         * reply, or in the detached element a complete string renders into, which belongs to
         * the live document all the same. So the `<img>` the parser built is replaced by what
         * core makes of the picture: the same one sent without a referrer when the image
         * policy lets it load, the link a held one becomes, or nothing. Its description is the
         * text the parser wrote inside it, which an `<img>` cannot show. The parser sets a
         * `src` on the image it is writing and on nothing else.
         */
        const writeImage = (node: Element, address: string): void => {
            const template = document.createElement('template');
            const picture = `<img src="${escapeAttr(address)}" alt="${escapeAttr(String(node.textContent))}">`;
            // In a link, core draws a held picture as a button: a link cannot hold another.
            const linked = node.closest('a') !== null;
            template.innerHTML = config.sanitizeHtml(linked ? `<a>${picture}</a>` : picture);
            node.replaceWith(...((linked && template.content.firstElementChild) || template.content).childNodes);
        };
        renderer.set_attr = (data, type, value) => {
            if (type === UNCLOSED) {
                // A closer never came: a mark, a bracket or a backtick was text, and so was
                // a display block a blank line or a block's line ended. The parser's own
                // renderer writes them back, opener included, around what they hold.
                const node = data.nodes[data.index]!;
                originalSetAttr(data, type, node.hasAttribute(OPEN) ? `${value === '\\[' ? '[' : value}\n` : value);
                return;
            }
            if (type === HREF && !isSafeUrl(value, 'a')) return;
            if (type === SRC) {
                writeImage(data.nodes[data.index]!, value);
                return;
            }
            if (type === LANG) {
                // `language-<token>` is what every one-shot renderer emits for a
                // fence, so this is not merely a filter: the streamed DOM and the
                // settled DOM stop diverging, `language-*` is the one prefix the
                // sanitizer's class policy deliberately exempts, and
                // `highlightMarkdownFences` can read a streamed fence's language.
                const token = value.trim().replace(LANG_TAIL, '');
                if (token) originalSetAttr(data, type, `language-${token}`);
                return;
            }
            originalSetAttr(data, type, value);
            if (type === HREF) {
                // Where it opens is the config's to say, the one the settled reply asks too,
                // so nothing moves when the reply ends.
                const node = data.nodes[data.index];
                if (node && node.tagName === 'A') {
                    const opens = config.decideLink(value);
                    if (opens.target) node.setAttribute('target', opens.target);
                    if (opens.rel) node.setAttribute('rel', opens.rel);
                }
            }
        };
        /*
         * Maths is read when a maths renderer is registered (`@aparte/plugin-katex`),
         * decided once per reply; without one, `$` and `\(` stay text. A formula becomes
         * the placeholder core's code-language engine draws — the markup
         * `@aparte/plugin-marked` writes — marked open until its closer arrives. The parser
         * writes one only once it is maths by Pandoc's rules, so a price never becomes one.
         * One the reply ended in the middle of goes back to text, as the settled reply
         * reads it.
         */
        const math = config.hasCodeLanguageRenderer('math');
        const originalAddToken = renderer.add_token;
        const originalEndToken = renderer.end_token;
        renderer.add_token = (data, type) => {
            if (type !== EQUATION_BLOCK && type !== EQUATION_INLINE) {
                originalAddToken(data, type);
                return;
            }
            // Inside its paragraph, as the parser writes it, so no <pre>: the class is what
            // tells the engine it is a display formula.
            const code = document.createElement('code');
            const kind = type === EQUATION_BLOCK ? 'math-display' : 'math-inline';
            code.className = `language-math ${kind}`;
            code.setAttribute(OPEN, '');
            const parent = data.nodes[data.index]!;
            data.nodes[++data.index] = parent.appendChild(code);
        };
        renderer.end_token = (data) => {
            const node = data.nodes[data.index]!;
            originalEndToken(data);
            if (!node.hasAttribute(OPEN)) return;
            node.removeAttribute(OPEN);
            const text = String(node.textContent);
            const reference = asReference(text, node.classList.contains('math-display'));
            if (reference !== null) node.replaceWith(reference);
        };
        const p = parser(renderer, { math });
        return {
            write: (chunk: string): void => { parser_write(p, chunk); },
            end: (): void => {
                parser_end(p);
                // The parser closes nothing at the end: a formula still open there never got
                // its closer.
                for (const code of target.querySelectorAll(`code[${OPEN}]`)) code.replaceWith(String(code.textContent));
            },
        };
    });
}
