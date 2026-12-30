/**
 * The `data-*` attributes a reply may not carry because a script of the page would obey them.
 *
 * The sanitizer refuses the ones core reads and keeps the others, which do nothing by themselves. In a page that
 * has a library's script, some do: Bootstrap's listens on the whole document, so a link of a reply that said
 * `data-bs-dismiss="alert" data-bs-target=".aparte-approval-args"` took the command out of an open approval, and
 * `data-turbo-method="delete"` turns a link into a request with the reader's cookies.
 *
 * A list of what is refused, so of the libraries we know of: another script that listens for a `data-*` of its
 * own is the app's to name, in a sanitizer chained before this one.
 *
 * One reader, `AparteConfig.sanitizeHtml`, after whichever sanitizer is set, for what a model wrote. Markup the
 * APP writes (a tool's `details`, the preview of an approval) keeps its own.
 */
import { rewriteStartTags, startTag } from './link-target.js';

const COMMANDS = new RegExp(`^data-(?:${[
    // Bootstrap 5; 3 and 4, whose names Foundation, AdminLTE and others took.
    'bs-.*', 'toggle', 'dismiss', 'slide', 'slide-to', 'ride', 'spy', 'open', 'close', 'widget', 'card-widget', 'lte-.*',
    // Rails and jquery-ujs, Turbo, Stimulus, pjax.
    'method', 'remote', 'confirm', 'disable-with', 'turbo', 'turbo-.*', 'controller', 'pjax',
    // htmx, jQuery's unobtrusive ajax.
    'hx-.*', 'ajax', 'ajax-.*',
    // UIkit, Preline, Flowbite, Micromodal.
    'uk-.*', 'hs-.*', 'modal-.*', 'drawer-.*', 'dropdown-.*', 'collapse-.*', 'dismiss-.*', 'tabs-.*', 'accordion', 'accordion-.*',
    'popover-.*', 'tooltip-.*', 'dial-.*', 'carousel-.*', 'micromodal-.*',
    // Datastar and Knockout, which run what is written in them as code.
    'on[:.-].*', 'init', 'effect', 'signals(?:[:.-].*)?', 'computed(?:[:.-].*)?', 'bind(?:[:.-].*)?', 'text', 'show', '(?:attr|class|style)[:.-].*',
].join('|')})$`);
const commands = (name: string): boolean => COMMANDS.test(name);

/** Whether a string may hold one: most of what a reply draws holds no `data-*` at all. */
const MAY_COMMAND = /[\s"'/]data-/i;

/** The reply's HTML without them; the same string when it held none. */
export function dropScriptCommands(html: string): string {
    if (!html || !MAY_COMMAND.test(html)) return html;
    if (typeof document === 'undefined') return dropScriptCommandsWithoutDom(html);
    const template = document.createElement('template');
    template.innerHTML = html;
    let changed = false;
    for (const el of Array.from(template.content.querySelectorAll('*'))) {
        for (const name of el.getAttributeNames()) {
            if (!commands(name)) continue;
            el.removeAttribute(name);
            changed = true;
        }
    }
    return changed ? template.innerHTML : html;
}

/** The same with no DOM (a server render, a Worker). Exported for the parity suite; not from the package barrel. */
export function dropScriptCommandsWithoutDom(html: string): string {
    return rewriteStartTags(html, (tag, attrs, written) => {
        const kept = attrs.filter(([name]) => !commands(name));
        return kept.length === attrs.length ? written : startTag(tag, kept);
    });
}
