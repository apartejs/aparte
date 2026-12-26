// @vitest-environment jsdom
/**
 * A reply keeps the classes and the `data-*` attributes that Markdown and highlighters write, and no other.
 *
 * With a kit of components, the chat's buttons wear the library's classes: a reply that wrote them drew an
 * Allow nobody could tell from the real one, and `position-fixed` covered the page. And the script of a library
 * listens for `data-*` on the whole page: `data-bs-dismiss="alert"` emptied an open approval of its command.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig } from '../aparte-config.js';
import { applyReplyMarkup, applyReplyMarkupWithoutDom, replyMarkupTest } from '../reply-markup.js';

afterEach(() => { vi.restoreAllMocks(); });

const HOSTILE = '<p>See <a href="/x" class="btn btn-primary" data-bs-dismiss="alert" data-bs-target=".aparte-approval-args">Why?</a></p>'
    + '<div class="position-fixed top-0 vw-100 vh-100 bg-white">Sign in again</div>'
    + '<a href="/account" data-turbo-method="delete" data-method="delete" data-hx-post="/pay">ok</a>';
const MARKDOWN = '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled=""> a</li></ul>'
    + '<pre><code class="hljs language-ts" data-highlighted="yes"><span class="hljs-keyword">const</span></code></pre>'
    + '<code class="language-math math-inline">x</code>'
    + '<section class="footnotes" data-footnotes=""><a class="footnote-backref" data-footnote-backref="">1</a></section>'
    + '<div class="markdown-alert markdown-alert-note">n</div>';

describe('what a reply wears', () => {
    it.each([['in a page', applyReplyMarkup], ['with no DOM', applyReplyMarkupWithoutDom]] as const)('%s: the names of a library go, those of Markdown stay', (_where, apply) => {
        const test = replyMarkupTest();
        const said = apply(HOSTILE, test);
        expect(said).not.toMatch(/class=|data-/);
        expect(said).toContain('<a href="/x">Why?</a>');
        expect(apply(MARKDOWN, test), 'the same string').toBe(MARKDOWN);
        expect(apply('<span class="hljs-string btn line">x</span>', test)).toBe('<span class="hljs-string line">x</span>');
    });

    it('both ways agree', () => {
        const test = replyMarkupTest({ classes: ['callout-*'], data: ['data-mention'] });
        for (const html of [HOSTILE, MARKDOWN, '<p CLASS="btn callout-x" Data-Mention="1" data-x>a<!-- class="btn" --></p>', 'class="btn" is text', '<p title=\'a class="btn"\'>x</p>']) {
            const same = (out: string): string => { const t = document.createElement('template'); t.innerHTML = out; return t.innerHTML; };
            expect(same(applyReplyMarkupWithoutDom(html, test)), html).toBe(same(applyReplyMarkup(html, test)));
        }
    });

    it('through the config: a reply, whichever the sanitizer, and what the app names; never core\'s own', () => {
        const cfg = new AparteConfig();
        cfg.setMarkdownProvider((md) => md);
        expect(cfg.renderMarkdown(HOSTILE)).not.toMatch(/class=|data-/);
        cfg.setHtmlSanitizer((html) => html);
        expect(cfg.renderMarkdown(HOSTILE)).not.toMatch(/class=|data-/);
        cfg.setReplyMarkup({ classes: ['callout', 'aparte-*'], data: ['data-mention', 'data-segment-id'] });
        const more = '<p class="callout btn aparte-btn" data-mention="u1" data-other="2" data-segment-id="s">x</p>';
        expect(cfg.renderMarkdown(more)).toContain('data-mention="u1"');
        expect(cfg.renderMarkdown(more)).not.toContain('data-other');
        cfg.reset();
        cfg.setMarkdownProvider((md) => md);
        cfg.setReplyMarkup({ classes: ['callout', 'aparte-*'], data: ['data-mention', 'data-segment-id'] });
        expect(cfg.renderMarkdown(more), 'the built-in sanitizer has the last word on core\'s names').toBe('<p class="callout" data-mention="u1">x</p>');
        cfg.reset();
        cfg.setMarkdownProvider((md) => md);
        expect(cfg.renderMarkdown(more), 'forgotten with the rest').toBe('<p>x</p>');
    });

    it('what the app writes keeps its classes: a highlighter\'s block, and markup said to be the app\'s', async () => {
        const cfg = new AparteConfig();
        cfg.setHighlightProvider(() => '<pre class="my-theme"><code><span class="tok-k" data-tok="k">if</span></code></pre>');
        expect(await cfg.highlightCode('if', 'ts')).toContain('<span class="tok-k" data-tok="k">');
        expect(cfg.sanitizeHtml('<p class="text-sm" data-id="1">x</p>', { from: 'app' })).toBe('<p class="text-sm" data-id="1">x</p>');
        expect(cfg.sanitizeHtml('<p class="text-sm" data-id="1">x</p>')).toBe('<p>x</p>');
    });

    it('is left alone by an app that turned the sanitizer off', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* it says so, once */ });
        const cfg = new AparteConfig();
        cfg.setMarkdownProvider((md) => md);
        cfg.setHtmlSanitizer(null);
        expect(cfg.renderMarkdown('<p class="mine">x</p>')).toBe('<p class="mine">x</p>');
    });
});
