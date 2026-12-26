/**
 * What a reply's HTML may wear: the classes and the `data-*` attributes Markdown and highlighters write,
 * and what the app names.
 *
 * The sanitizer refuses core's own names. With a kit of components the chat wears the library's: a reply
 * that wrote the classes of the app's button drew an Allow nobody could tell from the real one, and one
 * that wrote `position-fixed` covered the page. A `data-*` attribute does nothing by itself, but the script
 * of a library, or the framework of the site, listens for some of them on the whole page:
 * `data-bs-dismiss="alert"` took the command out of an open approval, and
 * `data-turbo-method="delete"` turns a link into a request with the reader's cookies. No list of those is
 * ever complete, so this is a list of what is kept.
 *
 * One reader, `AparteConfig.sanitizeHtml`, after whichever sanitizer is set, for what a model wrote. Markup
 * the APP writes (a tool's `details`, the preview of an approval, a highlighter's output) keeps its own.
 */
import { startTag, type TagAttrs } from './html-text.js';
import { rewriteTags } from './sanitize.js';

/** What a reply may carry besides what Markdown and highlighters write: names, or the start of names (`'callout-*'`). */
export interface AparteReplyMarkup {
    /** Classes: `['callout', 'callout-*']`. `['*']` keeps them all, as 1.x did. */
    readonly classes?: readonly string[];
    /** `data-*` attributes, by their whole name: `['data-mention']`. */
    readonly data?: readonly string[];
}

/** A test of a name against names and starts of names. */
export type NameTest = (name: string) => boolean;

const CLASSES = [
    'language-*', 'lang-*', 'math-inline', 'math-display',
    'hljs', 'hljs-*', 'shiki', 'shiki-*', 'line',
    'contains-task-list', 'task-list-item', 'task-list-item-*',
    'footnotes', 'footnote-*', 'data-footnote-*', 'markdown-alert', 'markdown-alert-*',
];
// The last two are core's: a held picture, which a second pass draws again from the policy whoever wrote it, and a
// formula still arriving.
const DATA = ['data-line', 'data-line-*', 'data-lang', 'data-language', 'data-theme', 'data-highlighted', 'data-highlighted-*', 'data-footnote', 'data-footnote-*', 'data-footnotes', 'data-aparte-image*', 'data-aparte-open'];

function named(names: readonly string[]): NameTest {
    const whole = new Set(names);
    const starts = names.filter((name) => name.endsWith('*')).map((name) => name.slice(0, -1));
    return (name) => whole.has(name) || starts.some((start) => name.startsWith(start));
}

/** Whether a reply keeps a class, and a `data-*` attribute, once the app has added its own. */
export interface ReplyMarkupTest { readonly keepsClass: NameTest; readonly keepsData: NameTest }
export const replyMarkupTest = (more: AparteReplyMarkup = {}): ReplyMarkupTest => ({
    keepsClass: named([...CLASSES, ...more.classes ?? []]),
    keepsData: named([...DATA, ...more.data ?? []]),
});

/** What becomes of an attribute: its value, or `null` when it goes. */
function kept(name: string, value: string, test: ReplyMarkupTest): string | null {
    if (name.startsWith('data-')) return test.keepsData(name) ? value : null;
    if (name !== 'class') return value;
    const tokens = value.split(/\s+/).filter((token) => token && test.keepsClass(token));
    return tokens.length ? tokens.join(' ') : null;
}

/** Whether a string may hold one of the two: most of what a reply draws holds neither. */
const MAY_WEAR = /[\s"'/](?:class|data-)/i;

/** The reply's HTML with what is not kept taken off; the same string when nothing was. */
export function applyReplyMarkup(html: string, test: ReplyMarkupTest): string {
    if (!html || !MAY_WEAR.test(html)) return html;
    if (typeof document === 'undefined') return applyReplyMarkupWithoutDom(html, test);
    const template = document.createElement('template');
    template.innerHTML = html;
    let changed = false;
    for (const el of Array.from(template.content.querySelectorAll('*'))) {
        for (const { name, value } of Array.from(el.attributes)) {
            const now = kept(name, value, test);
            if (now === value) continue;
            if (now === null) el.removeAttribute(name); else el.setAttribute(name, now);
            changed = true;
        }
    }
    return changed ? template.innerHTML : html;
}

/** The same with no DOM (a server render, a Worker). Exported for the parity suite; not from the package barrel. */
export function applyReplyMarkupWithoutDom(html: string, test: ReplyMarkupTest): string {
    return rewriteTags(html, (tag, attrs, written) => {
        const now: TagAttrs = [];
        for (const [name, value] of attrs) {
            const keeps = kept(name, value, test);
            if (keeps !== null) now.push([name, keeps]);
        }
        return now.length === attrs.length && now.every(([, value], i) => value === attrs[i]![1]) ? written : startTag(tag, now);
    });
}
