// @vitest-environment jsdom
/**
 * A `data-*` attribute does nothing by itself, but the script of a library listens for some of them on the whole
 * page. In a page with Bootstrap's, a link of a reply (`data-bs-dismiss="alert" data-bs-target=".aparte-approval-args"`)
 * took the command out of the approval that was open; with Rails' or Turbo's, `data-method="delete"` turns a link
 * into a request with the reader's cookies.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig } from '../aparte-config.js';
import { defaultSanitizer } from '../sanitize.js';
import { dropScriptCommands, dropScriptCommandsWithoutDom } from '../script-commands.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const HOSTILE = '<p>See <a href="/x" data-bs-dismiss="alert" data-bs-target=".aparte-approval-args">Why?</a></p>'
    + '<a href="/account" data-turbo-method="delete" data-method="delete" data-remote="true" data-hx-post="/pay">ok</a>'
    + '<div data-toggle="modal" data-dismiss="modal" data-controller="billing" data-ajax-url="/pay" data-tabs-toggle="#t" data-on:click="pay()" data-on-load="pay()" data-init="pay()" data-class:open="pay()">x</div>';
const BARE = '<p>See <a href="/x">Why?</a></p><a href="/account">ok</a><div>x</div>';
/** What Markdown, a highlighter, an extension of the app's and core itself write. */
const KEPT = '<p class="callout" data-line="3" data-md="x" data-mention="u1" data-methodology="a" data-toggled="b">hi</p>'
    + '<pre><code class="hljs" data-highlighted="yes">x</code></pre><section data-footnotes="">1</section><span data-aparte-open="">y</span>';

describe('a reply commands no script of the page', () => {
    it.each([['in a page', dropScriptCommands], ['with no DOM', dropScriptCommandsWithoutDom]] as const)('%s: the commands go, the rest stays as it was written', (_where, apply) => {
        expect(apply(HOSTILE)).toBe(BARE);
        expect(apply(KEPT), 'the same string').toBe(KEPT);
        expect(apply('<a DATA-BS-Toggle=modal href="/x?a=1&amp;b=2">x</a>')).toBe('<a href="/x?a=1&amp;b=2">x</a>');
        expect(apply('data-bs-toggle="x" is text<!-- <a data-bs-toggle="x"> -->')).toBe('data-bs-toggle="x" is text<!-- <a data-bs-toggle="x"> -->');
    });

    it('both ways agree', () => {
        const same = (out: string): string => { const t = document.createElement('template'); t.innerHTML = out; return t.innerHTML; };
        for (const html of [HOSTILE, KEPT, '<p title=\'a data-method="x"\' data-method=delete>x</p>', '<img src="a.png" alt="a &quot;b&quot;" data-remote>', '<a href="/x"data-method="delete"/>x</a>']) {
            expect(same(dropScriptCommandsWithoutDom(html)), html).toBe(same(dropScriptCommands(html)));
        }
    });

    it('in a reply, whichever sanitizer is set, drawn in a page or on a server', () => {
        const config = new AparteConfig();
        config.setMarkdownProvider((md) => md);
        config.setLinkTarget('external-only');
        for (const sanitizer of [defaultSanitizer, (html: string) => html]) {
            config.setHtmlSanitizer(sanitizer);
            expect(config.renderMarkdown(HOSTILE)).toBe(BARE);
        }
        vi.stubGlobal('DOMParser', undefined);
        vi.stubGlobal('document', undefined);
        expect(config.sanitizeHtml(HOSTILE)).toBe(BARE);
    });

    it('what the app wrote keeps its own: a tooltip in a tool\'s details', () => {
        const config = new AparteConfig();
        const tip = '<span data-bs-toggle="tooltip" title="Three files">3</span>';
        expect(config.sanitizeHtml(tip, { from: 'app' })).toBe(tip);
        expect(config.sanitizeHtml(tip)).toBe('<span title="Three files">3</span>');
    });

    it('is left alone by an app that turned the sanitizer off', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => { /* it says so, once */ });
        const config = new AparteConfig();
        config.setHtmlSanitizer(null);
        expect(config.sanitizeHtml('<p data-toggle="x">x</p>')).toBe('<p data-toggle="x">x</p>');
    });
});
