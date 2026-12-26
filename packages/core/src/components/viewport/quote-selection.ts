/**
 * Quote part of a reply into the composer.
 *
 * A person selects words in one of the AI's replies; a "Quote" button floats over the
 * selection, and a click puts the passage at the head of the composer as a pill, which the
 * message carries as a Markdown quote (`> …`) when it is sent. The keyboard and touch path is a
 * "Quote" action in the reply's bar: it quotes what is selected in that reply, else the whole
 * reply. Off until `setupQuoteSelection()` is called: nothing listens before, and the function
 * it returns takes everything back.
 *
 * The button lives beside the transcript and in the top layer, as the citation card does: the
 * bubble and the transcript both clip what they paint.
 */
import { aparteGlobalConfig, contextConfig, type AparteConfig } from '../../config/index.js';
import { roleClass } from '../../roles/dress.js';
import { quoteIcon } from '../../icons/glyphs.js';
import { answersEscape } from '../../utils/escape-key.js';
import { placeFloating } from '../../utils/place-floating.js';
import type { AparteComposerToken } from '../../types/index.js';
import { wordOf } from '../../config/locale.js';

/** The longest passage a quote carries, in UTF-16 units; a longer one is cut and ends with "…". */
const MAX_QUOTE = 4000;
/** The longest excerpt the pill shows. */
const MAX_LABEL = 40;
const ACTION_ID = 'quote';
/** Where a reply's words are: its plain content, a text segment, a code segment. */
const TEXT_PARTS = '.aparte-content, .aparte-segment-text, .aparte-segment-code';
/** Parts of a reply that are not its words: a tool's row, its reasoning, its progress. */
const NOT_THE_REPLY = '.aparte-segment-tool-call, .aparte-segment-thinking, .aparte-segment-activity';
/** What a quote leaves out of the text it reads: controls, a code card's header, text meant for a screen reader only. */
const UNREAD = 'button, .aparte-code-header, .aparte-sr-only, [aria-hidden="true"]';
const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'TABLE', 'FIGURE', 'HR']);

interface ComposerInput extends HTMLElement {
    insertToken(from: number, to: number, token: AparteComposerToken): void;
    focusEnd(): void;
}

interface Picked { bubble: Element; range: Range; text: string }

/** Every line of the passage behind `> `, then a blank line, so what the person writes after it is not quoted too. */
function quoteLines(text: string): string {
    return `${text.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')}\n\n`;
}

/** A reply the AI wrote: not the person's message, not a person on the assistant's side, not a notice. */
function isReply(bubble: Element): boolean {
    return bubble.getAttribute('data-role') === 'assistant'
        && bubble.getAttribute('data-author-type') !== 'human'
        && !bubble.hasAttribute('data-kind');
}

function insideARowOf(el: Element, bubble: Element): boolean {
    const row = el.closest(NOT_THE_REPLY);
    return row !== null && bubble.contains(row);
}

/**
 * The words of a range — only what lies in a reply's text parts, so the chrome a selection runs
 * over (a branch label, a time) stays out — with a line break after each block: what
 * `Selection.toString()` gives in one engine and not the next.
 */
function textOf(range: Range): string {
    const out: string[] = [];
    const atLineStart = (): boolean => out.length === 0 || (out[out.length - 1] ?? '').endsWith('\n');
    const walk = (node: Node, inWords: boolean, inPre: boolean): void => {
        if (node.nodeType === Node.TEXT_NODE) {
            if (!inWords) return;
            // Code keeps its spaces; elsewhere a run of them is one, as the page shows it, so the
            // indentation of the markup that drew a reply does not become the quote's.
            const text = inPre ? node.textContent ?? '' : (node.textContent ?? '').replace(/\s+/g, ' ');
            out.push(atLineStart() && !inPre ? text.replace(/^ /, '') : text);
            return;
        }
        let here = inWords;
        let pre = inPre;
        if (node instanceof Element) {
            if (node.matches(UNREAD) || node.matches(NOT_THE_REPLY)) return;
            if (node.tagName === 'BR') {
                if (inWords) out.push('\n');
                return;
            }
            // A formula is quoted by its source, which is what a person can paste back: the
            // glyphs drawn for it and the MathML a screen reader reads would each give it again.
            if (node.localName === 'math') {
                const source = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
                if (inWords && source) out.push(node.getAttribute('display') === 'block' ? `$$${source}$$` : `$${source}$`);
                return;
            }
            if (node.matches(TEXT_PARTS)) here = true;
            if (node.tagName === 'PRE') pre = true;
        }
        node.childNodes.forEach((child) => walk(child, here, pre));
        if (here && node instanceof Element && BLOCKS.has(node.tagName)) out.push('\n');
    };
    const common = range.commonAncestorContainer;
    const commonElement = common instanceof Element ? common : common.parentElement;
    walk(range.cloneContents(), Boolean(commonElement?.closest(TEXT_PARTS)), Boolean(commonElement?.closest('pre')));
    return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Text a person sees: not hidden, where the engine can say. */
function rendered(el: Element): boolean {
    return typeof el.checkVisibility === 'function' ? el.checkVisibility() : !el.closest('[hidden]');
}

/**
 * The selection, when it takes words from one reply and nothing from outside it, and those words.
 * A triple click runs the range on to the start of the next block, over the reply's own chrome:
 * text of the same message that is not its words is passed over, not refused.
 */
function picked(doc: Document): Picked | null {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const root = range.commonAncestorContainer;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let bubble: Element | null = null;
    let words = false;
    for (let n: Node | null = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode(); n; n = walker.nextNode()) {
        if (!range.intersectsNode(n) || !(n.textContent ?? '').trim()) continue;
        const parent = n.parentElement;
        if (!parent || parent.closest(UNREAD) || !rendered(parent)) continue;
        const owner = parent.closest('aparte-chat-bubble');
        if (!owner || (bubble !== null && owner !== bubble)) return null;
        bubble = owner;
        const part = parent.closest(TEXT_PARTS);
        if (part && part.closest('aparte-chat-bubble') === owner && !insideARowOf(part, owner)) words = true;
        if (root.nodeType === Node.TEXT_NODE) break;
    }
    if (!words || !bubble || !isReply(bubble)) return null;
    const text = textOf(range);
    return text ? { bubble, range, text } : null;
}

/** The words of a whole reply: each of its visible text parts, in order. */
function wholeReply(bubble: Element): string {
    const doc = bubble.ownerDocument;
    return Array.from(bubble.querySelectorAll<HTMLElement>(TEXT_PARTS))
        .filter((part) => part.closest('aparte-chat-bubble') === bubble
            && !insideARowOf(part, bubble)
            && part.style.display !== 'none'
            && !part.parentElement?.closest(TEXT_PARTS))
        .map((part) => {
            const range = doc.createRange();
            range.selectNodeContents(part);
            return textOf(range);
        })
        .filter(Boolean)
        .join('\n\n');
}

/** The composer of the chat this reply is in: inside the chat, else the one that names it in `target`. */
function composerInputOf(bubble: Element): ComposerInput | null {
    const chat = bubble.closest('[data-aparte-chat]');
    if (!chat) return null;
    const doc = bubble.ownerDocument;
    const own = Array.from(chat.querySelectorAll('aparte-composer')).find((c) => c.closest('[data-aparte-chat]') === chat);
    const composer = own ?? (chat.id
        ? Array.from(doc.querySelectorAll('aparte-composer[target]')).find((c) => c.getAttribute('target') === chat.id)
        : undefined);
    return (composer?.querySelector('aparte-composer-input') as ComposerInput | null) ?? null;
}

function cut(text: string): string {
    if (text.length <= MAX_QUOTE) return text;
    let head = text.slice(0, MAX_QUOTE);
    // Never half of a surrogate pair at the cut.
    if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
    return `${head}…`;
}

function excerpt(text: string): string {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length > MAX_LABEL ? `${flat.slice(0, MAX_LABEL).trimEnd()}…` : flat;
}

/**
 * Lets a person quote part of a reply into the composer: select words in a reply of the AI and
 * press the "Quote" button that appears over them, or the "Quote" action in the reply's bar
 * (the keyboard and touch path: what is selected in that reply, else the whole reply). The
 * passage goes at the head of the composer as a pill, `{ kind: 'quote', data: { messageId } }`,
 * and the message carries `format(passage)` in its place — by default every line behind `> `,
 * then a blank line. A passage longer than 4,000 characters is cut and ends with "…".
 *
 * Off until called. Returns the function that takes everything back: the listeners, the button,
 * the bar action.
 *
 * @example
 * const stop = setupQuoteSelection();
 * // a language of your own for the quote:
 * setupQuoteSelection({ format: (text) => `Regarding: "${text}"\n\n` });
 */
export function setupQuoteSelection(options: { format?: (text: string) => string; config?: AparteConfig } = {}): () => void {
    const config = options.config ?? aparteGlobalConfig;
    const format = options.format ?? quoteLines;
    const doc = document;
    let button: HTMLButtonElement | null = null;
    let current: Picked | null = null;
    let pointerDown = false;
    let pending: ReturnType<typeof setTimeout> | null = null;

    // One live region for the setup's life: one created with its text is not reliably read out.
    const status = doc.createElement('p');
    status.className = 'aparte-sr-only';
    status.setAttribute('role', 'status');
    doc.body?.append(status);

    const announce = (message: string): void => {
        if (!status.isConnected) doc.body.append(status);
        // The same words twice in a row are not read again: the second differs by a space.
        status.textContent = status.textContent === message ? `${message}${String.fromCharCode(0xa0)}` : message;
    };

    const hide = (): void => {
        current = null;
        button?.remove();
    };

    const escape = (): boolean => {
        if (!button?.isConnected) return false;
        hide();
        return true;
    };

    const place = (): void => {
        if (!button || !current) return;
        const rect = typeof current.range.getBoundingClientRect === 'function'
            ? current.range.getBoundingClientRect()
            : current.bubble.getBoundingClientRect();
        placeFloating(rect, button, { side: 'above', rtl: button.dir === 'rtl' });
    };

    const quote = (bubble: Element, text: string): void => {
        const input = composerInputOf(bubble);
        if (!input) return;
        const passage = cut(text);
        input.insertToken(0, 0, {
            kind: 'quote',
            label: excerpt(passage),
            text: format(passage),
            data: { messageId: bubble.getAttribute('message-id') },
        });
        input.focusEnd();
        hide();
        announce(wordOf(contextConfig(bubble).getLocale(), 'quoteAdded'));
    };

    const show = (found: Picked): void => {
        current = found;
        const locale = contextConfig(found.bubble).getLocale();
        if (!button) {
            button = doc.createElement('button');
            button.type = 'button';
            button.addEventListener('click', () => {
                if (current) quote(current.bubble, current.text);
            });
        }
        const dress = roleClass(found.bubble, 'button', 'root', { emphasis: 'soft', size: 'sm' });
        button.className = `${dress} aparte-quote-btn`;
        const label = doc.createElement('span');
        label.textContent = wordOf(locale, 'quoteSelection');
        button.innerHTML = config.getIcon(ACTION_ID) ?? quoteIcon;
        button.append(label);
        // It inherits nothing from the transcript it sits beside: it takes its direction.
        const transcript = found.bubble.closest('.aparte-viewport-container, aparte-chat-viewport') ?? doc.documentElement;
        button.dir = getComputedStyle(transcript).direction === 'rtl' ? 'rtl' : 'ltr';
        if (!button.isConnected) {
            const top = typeof button.showPopover === 'function';
            if (top) button.popover = 'manual';
            const thread = found.bubble.closest('aparte-chat-viewport');
            (thread?.parentElement ?? doc.body).append(button);
            if (top) button.showPopover();
            // Before an app's dialog around the chat, which may hear the key ahead of the listener below.
            if (thread) answersEscape(thread, escape);
        }
        place();
    };

    const check = (): void => {
        pending = null;
        const found = picked(doc);
        if (found) show(found);
        else hide();
    };

    const onSelectionChange = (): void => {
        // While a pointer drags out a selection, the button would chase it: it waits for the release.
        if (!pointerDown) check();
    };
    const onPointerDown = (event: PointerEvent): void => {
        if (button?.contains(event.target as Node)) return;
        pointerDown = true;
    };
    const onPointerUp = (): void => {
        if (!pointerDown) return;
        pointerDown = false;
        if (pending) clearTimeout(pending);
        // The selection a release makes is final once the release has been handled.
        pending = setTimeout(check, 0);
    };
    const onMouseDown = (event: MouseEvent): void => {
        // Pressing the button, or the bar action, must not clear the selection it quotes.
        const target = event.target as Element | null;
        if (button?.contains(target) || target?.closest?.(`[data-action="custom:${ACTION_ID}"]`)) event.preventDefault(); // safe-attr: a selector holding a module constant
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        // Taken, so a launcher around the chat does not close on the same key.
        if (event.key === 'Escape' && escape()) event.preventDefault();
    };
    const onMove = (): void => place();
    // Another kit, or another language, while it floats.
    const onConfigChange = (): void => { if (current) show(current); };

    doc.addEventListener('selectionchange', onSelectionChange);
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('pointerup', onPointerUp, true);
    // A touch that becomes a scroll, or a drag of the selected text, ends in pointercancel: no pointerup comes.
    doc.addEventListener('pointercancel', onPointerUp, true);
    doc.addEventListener('mousedown', onMouseDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('aparte-config-change', onConfigChange);

    config.registerAction({
        id: ACTION_ID,
        label: 'quoteSelection',
        icon: ACTION_ID,
        iconFallback: quoteIcon,
        zones: ['bubble'],
        bubble: { roles: ['assistant'], authorTypes: ['ai'] },
        onClick: (event) => {
            const bubble = (event.currentTarget as Element | null)?.closest('aparte-chat-bubble');
            if (!bubble || !isReply(bubble)) return;
            const found = picked(doc);
            const text = found?.bubble === bubble ? found.text : wholeReply(bubble);
            if (text) quote(bubble, text);
        },
    });

    return () => {
        if (pending) clearTimeout(pending);
        doc.removeEventListener('selectionchange', onSelectionChange);
        doc.removeEventListener('pointerdown', onPointerDown, true);
        doc.removeEventListener('pointerup', onPointerUp, true);
        doc.removeEventListener('pointercancel', onPointerUp, true);
        doc.removeEventListener('mousedown', onMouseDown, true);
        doc.removeEventListener('keydown', onKeyDown, true);
        window.removeEventListener('scroll', onMove, true);
        window.removeEventListener('resize', onMove);
        window.removeEventListener('aparte-config-change', onConfigChange);
        config.unregisterAction(ACTION_ID);
        hide();
        button = null;
        status.remove();
    };
}
