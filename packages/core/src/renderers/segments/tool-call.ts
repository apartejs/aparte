/**
 * A tool call and its result — the biggest of the nine, and the one an app most often replaces.
 *
 * One renderer, one file; the registry that consumes them is in
 * `../segment-renderers.ts`.
 */
import { escapeHtml, escapeAttr } from '../../utils/escape.js';
import { contextConfig } from '../../config/index.js';
import { redress, roleClass } from '../../roles/dress.js';
import type {
    AparteSegmentRenderer,
    AparteToolCallSegment,
    AparteToolLine,
    AparteToolLineOpen,
    AparteToolRenderer,
} from '../../types/index.js';
import { injectToolRendererStyles } from '../tool-renderer-styles.js';
import { copyButtonMarkup, wireCopyButton, relabelCopyButton } from '../copy-button.js';
import { describeToolInput } from '../../utils/tool-input.js';
import { toolNameOf, toolTargetPartsOf, toolLineOf, toolActivityOf, toolLineNoteOf } from '../../utils/tool-line.js';

/**
 * The arguments as text, or `''` when there are none worth showing.
 *
 * The body moved to `utils/tool-input.ts` when the approval panel started showing the
 * same arguments: the row is the anchor and the panel is where the decision is made,
 * so a person must not be able to read the two differently. See that file for why it
 * is pretty-printed JSON.
 */
function describeInput(segment: AparteToolCallSegment): string {
    return describeToolInput(segment.toolCall?.input, contextConfig().getToolInputFormatter(segment.toolCall?.name ?? ''));
}

/**
 * The state badge: a glyph AND a word.
 *
 * One function so `render` and `update` cannot disagree.
 *
 * The word matters: a bare cross beside a tool's name reads as a button that removes
 * it, so the state is labelled rather than only drawn. The badge is also where the
 * COLOUR lives; the rest of the row stays quiet, so a finished tool call does not
 * shout louder than the reply it belongs to.
 */
function stateBadge(segment: AparteToolCallSegment): string {
    const cfg = contextConfig();
    const status = segment.status ?? 'pending';
    // Literal `t('…')` reads, typed and visible to the locale guard.
    const word = (text: string): string => escapeHtml(text);
    // Paused for a person: two bars, so the one state a reader must act on wears a glyph
    // like every other — it used to be the only bare word in the row.
    if (status === 'awaiting-approval') return `${cfg.getIcon('pause')}${word(cfg.t('approvalWaiting'))}`;
    // Waiting its turn: on screen where the model wrote it, not running yet.
    if (isQueued(segment)) return word(cfg.t('toolQueued'));
    if (status === 'pending') return word(cfg.t('toolRunning'));
    if (status === 'resolved') return `${cfg.getIcon('check')}${word(cfg.t('toolCompleted'))}`;
    if (status === 'rejected') return `${cfg.getIcon('close')}${word(cfg.t('toolRejected'))}`;
    // A stop square, not the cross rejected wears: stopped and declined are two
    // different outcomes, and they used to share the glyph and the colour.
    if (status === 'aborted') return `${cfg.getIcon('stop')}${word(cfg.t('toolStopped'))}`;
    // A crash is a third outcome: not declined, not stopped — the handler threw. The mark every
    // error of the chat wears, since the cross is the reader's own refusal.
    if (status === 'failed') return `${cfg.getIcon('error')}${word(cfg.t('toolFailed'))}`;
    return '';
}

/**
 * The note after the state word: why the call ended, for the PERSON reading the row.
 *
 * `result` on a refused call is the sentence the model read, written about the reader in
 * the third person and in English; it is not shown to them any more. Who refused and what
 * they said ride on the segment (`refusal`), and why a call stopped (`abortCause`), so the
 * row says it in the reader's language. `''` when the state word is the whole story — a
 * bare refusal, a Stop — or when the segment predates those fields.
 */
function reasonOf(segment: AparteToolCallSegment): string {
    const cfg = contextConfig();
    if (segment.status === 'rejected') {
        const by = segment.refusal?.by;
        if (by === 'policy') return cfg.t('toolRefusedByPolicy');
        if (by === 'earlier-refusal') return cfg.t('toolNotRunAfterRefusal');
        if (by === 'earlier-failure') return cfg.t('toolNotRunAfterFailure');
        const said = segment.refusal?.instruction?.trim();
        return said ? cfg.t('toolRejectedSaid').replace('{instruction}', () => said) : '';
    }
    if (segment.status === 'aborted') {
        switch (segment.abortCause) {
            case 'timeout': return cfg.t('toolTimedOut');
            case 'no-handler': return cfg.t('toolUnavailable');
            case 'no-resolver': return cfg.t('toolNoApprover');
            case 'turn-limit': return cfg.t('toolTurnLimit');
            case 'page': return cfg.t('toolPageClosed');
            default: return '';
        }
    }
    return '';
}

/**
 * The row's trailing note: why the call ended, then what the tool-line provider adds ("3
 * tools · 12 s") — one place after the state word, both in the reader's language.
 */
function noteOf(segment: AparteToolCallSegment, line: AparteToolLine | undefined): string {
    return [reasonOf(segment), toolLineNoteOf(segment, line, contextConfig())].filter(Boolean).join(' · ');
}

/**
 * What the detail shows under the arguments: the result, as Output — except on a call
 * refused by someone the segment names. Its `result` is then the sentence the MODEL read
 * (a policy's included, which is written to the model: "Describe what you would do
 * instead…"), so the person reads the note and no Output. A refused segment saved before
 * `refusal` existed keeps its Output, as it always read.
 */
function outcomeOf(segment: AparteToolCallSegment): { key: 'toolOutput'; text: string } | null {
    const text = displayText(segment.result ?? '');
    if (!text) return null;
    if (segment.status === 'rejected' && segment.refusal) return null;
    return { key: 'toolOutput', text };
}

/**
 * What is behind the row's line, from its display's `details`: nothing (the default, `false`,
 * or a function that returned `''`), the raw parts (`true`: Input and Output), or what the
 * app's function drew. A function that throws is nothing too, never the raw parts: an app
 * that wrote one did so to keep its reader from them.
 */
type Behind = { kind: 'parts' } | { kind: 'none' } | { kind: 'body'; body: HTMLElement | string };

function behindOf(segment: AparteToolCallSegment, line: AparteToolLine | undefined, row?: Element): Behind {
    // The app's display first. `true` asks for what there is to show: what the tool-line provider puts
    // there (a sub-agent's conversation), else the raw parts, so that one `'*'` entry fits every tool.
    const own = contextConfig().getToolDisplay(segment.toolCall?.name ?? '')?.details;
    const details = own === undefined || own === true ? line?.details ?? own : own;
    if (details === true) return { kind: 'parts' };
    if (typeof details !== 'function') return { kind: 'none' };
    try {
        // The element this row already shows, for the function to keep: asked of THIS row,
        // so two rows of the same call never share one.
        const out = details(segment, row ? heldBy(row) : undefined);
        if (!out) return { kind: 'none' };
        // A string goes through the HTML sanitizer, as Markdown does: this is the simple API,
        // and what it shows comes straight from a tool's result — a page title, a snippet —
        // that an app may interpolate unescaped. An element is the app's own, as built.
        return { kind: 'body', body: typeof out === 'string' ? contextConfig().sanitizeHtml(out) : out };
    } catch {
        return { kind: 'none' };
    }
}

/**
 * The row's disclosure: the row itself, or — a row with an Open button, which stands beside
 * the disclosure rather than in its summary (see `drawDefault`) — the `<details>` it wraps.
 */
function disclosureOf(row: Element): HTMLDetailsElement | null {
    if (row.tagName === 'DETAILS') return row as HTMLDetailsElement;
    return row.querySelector<HTMLDetailsElement>(':scope > details.aparte-tool-disclosure');
}

/** A running call may be updated many times a second (what it writes): the row is written only where it changes. */
const setStatus = (element: Element, status: string): void => {
    if (element.getAttribute('data-status') !== status) element.setAttribute('data-status', status);
};

/** The container of an app's detail, when the row holds one (stamped when it is drawn). */
const appDetailOf = (element: Element): Element | null =>
    element.querySelector(':scope > .aparte-tool-detail[data-details="app"], :scope > .aparte-tool-disclosure > .aparte-tool-detail[data-details="app"]');

/**
 * Put what the app drew behind the line. Its own markup, so the whole detail is replaced;
 * the `<details>` around it stays, and with it what the reader opened. An update brings new
 * data, so new nodes: listeners the app attached read the call they were made for.
 *
 * Except an element that is ALREADY in place: the app's function handed back the one it
 * keeps and completes itself (a sub-agent's conversation, growing under the line), so there
 * is nothing to write — and serialising it would re-read the whole of it on every token.
 */
function setBody(element: Element, body: HTMLElement | string): void {
    const detail = element.querySelector('.aparte-tool-detail');
    if (!detail) return;
    if (typeof body !== 'string' && body.parentNode === detail) return;
    if (typeof body === 'string') {
        detail.innerHTML = body;
        heldBodies.delete(detail);
    } else {
        detail.replaceChildren(body);
        heldBodies.set(detail, body);
    }
    drawnBodies.set(detail, serialized(body));
}

/** The element an app's function returned for a detail, while that detail still shows it. */
const heldBodies = new WeakMap<Element, HTMLElement>();

/** What a row shows behind its line from the app's function, when that is an element. */
function heldBy(row: Element): HTMLElement | undefined {
    const detail = appDetailOf(row);
    const body = detail ? heldBodies.get(detail) : undefined;
    return body && body.parentNode === detail ? body : undefined;
}

/**
 * What the app's function last drew into a detail, as markup: the base the next relabel
 * compares against. Not the live DOM — that also holds what the reader opened and what the
 * app's own code changed since, which a relabel must not undo.
 */
const drawnBodies = new WeakMap<Element, string>();

const serialized = (body: HTMLElement | string): string => (typeof body === 'string' ? body : body.outerHTML);

/**
 * On a config change (a language switch, but also a model picked in the selector), what
 * the app's function draws now, merged into the nodes already there.
 *
 * Three ways: what it drew last time, what it draws now, and what is on screen. Unchanged
 * output touches nothing — so a model switch leaves the detail exactly as the reader and
 * the app left it. Changed words or attributes are written where they changed, and only
 * there: a nested disclosure the reader opened, a class the app's code set, stay. The
 * relabel contract adds and removes no node (the viewport reads that as content arriving),
 * so only a detail whose SHAPE changed — between the two drawings, or on screen since — is
 * replaced, which a language switch rarely does. An element the function hands back that
 * is already in place is the app's to manage, and left alone.
 */
function relabelBody(detail: Element, body: HTMLElement | string): void {
    if (typeof body !== 'string' && detail.contains(body)) {
        drawnBodies.set(detail, body.outerHTML);
        return;
    }
    const before = drawnBodies.get(detail);
    const now = serialized(body);
    if (before === now) return;
    const next = document.createElement('div');
    if (typeof body === 'string') next.innerHTML = body;
    else next.append(body);
    const prev = document.createElement('div');
    if (before !== undefined) prev.innerHTML = before;
    if (before !== undefined && sameShape(prev, next) && sameShape(prev, detail)) patchChanges(detail, prev, next);
    else {
        detail.replaceChildren(...Array.from(next.childNodes));
        if (typeof body === 'string') heldBodies.delete(detail);
        else heldBodies.set(detail, body);
    }
    drawnBodies.set(detail, now);
}

/** Whether two trees have the same nodes, of the same kinds and tags, in the same order. */
function sameShape(a: Node, b: Node): boolean {
    if (a.childNodes.length !== b.childNodes.length) return false;
    for (let i = 0; i < a.childNodes.length; i++) {
        const x = a.childNodes[i]!;
        const y = b.childNodes[i]!;
        if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || !sameShape(x, y)) return false;
    }
    return true;
}

/**
 * Write onto `live` what changed from `prev` to `next`, node for node — three trees of the
 * same shape. A text or an attribute `prev` and `next` agree on is not written, whatever
 * `live` holds now.
 */
function patchChanges(live: Node, prev: Node, next: Node): void {
    for (let i = 0; i < live.childNodes.length; i++) {
        const l = live.childNodes[i]!;
        const p = prev.childNodes[i]!;
        const n = next.childNodes[i]!;
        if (l instanceof Element && p instanceof Element && n instanceof Element) {
            for (const { name, value } of Array.from(n.attributes)) {
                if (p.getAttribute(name) !== value) l.setAttribute(name, value);
            }
            for (const { name } of Array.from(p.attributes)) {
                if (!n.hasAttribute(name)) l.removeAttribute(name);
            }
            patchChanges(l, p, n);
        } else if (p.nodeValue !== n.nodeValue) {
            l.nodeValue = n.nodeValue;
        }
    }
}

/** Write the note into its container — always in the pill, like the target, so `update` can patch it. */
function setNote(element: Element, segment: AparteToolCallSegment, line: AparteToolLine | undefined): void {
    const el = element.querySelector('.aparte-tool-note');
    if (!el) return;
    const text = noteOf(segment, line);
    if (el.textContent !== text) el.textContent = text;
    el.toggleAttribute('hidden', !text);
    // Its own title: one line cut by an ellipsis must still be readable whole — the
    // person's own words, among others.
    if (text) el.setAttribute('title', text);
    else el.removeAttribute('title');
}

/**
 * Write one part's text, or take the part out when there is nothing to show.
 *
 * `textContent`, never `innerHTML`: the arguments are the MODEL's and the result is
 * whatever a tool returned, so both are the exact shape the escaping guard exists for.
 * The colour comes afterwards, from a provider whose output is sanitised.
 */
function setPart(element: HTMLElement, part: 'input' | 'output', text: string, labelKey: 'toolInput' | 'toolOutput'): void {
    const existing = element.querySelector<HTMLElement>(`[data-part="${part}"]`);  // safe-attr: selector position, and `part` is a typed literal union ('input' | 'output') — not input
    if (!text) { existing?.remove(); return; }
    if (existing) {
        const code = existing.querySelector('code');
        if (code && code.textContent !== text) code.textContent = text;
        const label = existing.querySelector('.aparte-tool-part-label');
        const word = contextConfig().t(labelKey);
        if (label && label.textContent !== word) label.textContent = word;
        existing.querySelector('.aparte-tool-part-body')?.setAttribute('aria-label', word);
        return;
    }
    // The part appeared between two updates — a call that had no result now has one.
    const detail = element.querySelector('.aparte-tool-detail');
    if (!detail) return;
    const cfg = contextConfig();
    const wrap = document.createElement('div');
    wrap.className = 'aparte-tool-part';
    wrap.dataset['part'] = part;  // safe-attr: a typed literal union ('input' | 'output'), not input
    const head = document.createElement('div');
    head.className = 'aparte-tool-part-head';
    const label = document.createElement('span');
    label.className = 'aparte-tool-part-label';
    label.textContent = cfg.t(labelKey);
    const tpl = document.createElement('template');
    tpl.innerHTML = copyButtonMarkup('aparte-tool-copy');
    head.append(label, tpl.content);
    const body = document.createElement('div');
    body.className = 'aparte-tool-part-body';
    // A scrolling region past --aparte-tool-part-max-height: focusable and named, so a
    // keyboard can reach what overflows (the reasoning block's precedent).
    body.setAttribute('role', 'region');
    body.tabIndex = 0;
    body.setAttribute('aria-label', label.textContent);
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = text;
    pre.appendChild(code);
    body.appendChild(pre);
    wrap.append(head, body);
    // Input before output, whichever arrived first.
    if (part === 'input') detail.prepend(wrap);
    else detail.appendChild(wrap);
    wireParts(wrap);
}

/**
 * Wire each part's copy button, once: from `setup` for the parts the row was drawn with,
 * from `setPart` for one that appears on an update. It copies what the part holds at the
 * click — an update may have rewritten it since.
 */
function wireParts(root: Element): void {
    for (const button of root.querySelectorAll<HTMLElement>('.aparte-tool-copy')) {
        if (button.dataset['wired']) continue;
        button.dataset['wired'] = '1';
        const part = button.closest('.aparte-tool-part');
        wireCopyButton(button, () => part?.querySelector('.aparte-tool-part-body')?.textContent ?? '');
    }
}

/** Past this size a part is shown as it came: parsing and colouring it would cost the frame. */
const JSON_PART_LIMIT = 200_000;

/** The value when `text` is a JSON object or array, else `undefined` — a scalar is not "JSON" to a reader. */
function jsonStructureOf(text: string): object | undefined {
    const trimmed = text.trim();
    if (trimmed.length > JSON_PART_LIMIT || !(trimmed.startsWith('{') || trimmed.startsWith('['))) return undefined;
    try {
        const value: unknown = JSON.parse(trimmed);
        return value !== null && typeof value === 'object' ? value : undefined;
    } catch {
        return undefined;
    }
}

/** A part's text as shown: a JSON object or array pretty-printed, as the input is; anything else as it came. */
function displayText(raw: string): string {
    const value = jsonStructureOf(raw);
    return value === undefined ? raw : JSON.stringify(value, null, 2);
}

/**
 * Colour the parts that are JSON, best-effort.
 *
 * Async and from `setup`/`update`, the same shape the `code` segment uses: `render`
 * returns escaped text so the block is readable with no provider at all, and a
 * registered highlighter upgrades it after. A failure degrades to the escaped text
 * rather than to an empty box.
 *
 * `json` only for a part that IS JSON. Both parts used to go as `json` whatever they
 * held — a prose result, a shell transcript, a formatter's sentence came back tinted as
 * if it were an object. Anything else stays the text it is, and the highlighter is not
 * asked.
 */
function highlightParts(element: HTMLElement): void {
    const cfg = contextConfig();
    for (const body of element.querySelectorAll<HTMLElement>('.aparte-tool-part-body')) {
        const text = body.querySelector('code')?.textContent ?? '';
        if (!text || jsonStructureOf(text) === undefined) continue;
        void cfg.highlightCode(text, 'json').then((html) => {
            // Re-read: an update may have replaced this text while we awaited.
            if ((body.querySelector('code')?.textContent ?? '') !== text) return;
            body.innerHTML = html;
        }).catch(() => { /* the escaped text already reads correctly */ });
    }
}

/**
 * What the call targets, from the summary registered for its tool, else the tool-line
 * provider's — `''` when neither says anything, or when the summary throws: a summary reads
 * model-chosen input, and a bad one must cost the row its one line, not the bubble its render.
 */
function toolTarget(segment: AparteToolCallSegment, line: AparteToolLine | undefined): { text: string; isWords: boolean } {
    return toolTargetPartsOf(segment, contextConfig(), line);
}

/**
 * Write the target into its container, which is always in the pill for the same reason
 * the spinner is: `update` patches in place, and the arguments a summary reads can still
 * be arriving when the row is first drawn. `relabel` calls it too, so a summary
 * registered after the row was drawn reaches it on the next config change.
 */
function setTarget(element: Element, segment: AparteToolCallSegment, line: AparteToolLine | undefined): void {
    const el = element.querySelector('.aparte-tool-target');
    if (!el) return;
    const { text, isWords } = toolTarget(segment, line);
    if (el.textContent !== text) el.textContent = text;
    el.toggleAttribute('hidden', !text);
    el.classList.toggle('aparte-tool-target--words', isWords);
}

/**
 * Write what the call is doing now (the tool-line provider's `activity`) into its container —
 * always in the line, like the target, so a relabel can write it without adding a node, and
 * `hidden` when there is nothing to say. Its own line under the
 * name (the stylesheet wraps it there), so it is the line's last child, after the note. Plain text, and no
 * live region of its own: inside the transcript's log, a streaming reply is `aria-busy`, so
 * its changes are not announced one by one; a screen reader reads it with the row.
 */
function setActivity(element: Element, segment: AparteToolCallSegment, line: AparteToolLine | undefined): void {
    const el = element.querySelector('.aparte-tool-activity');
    if (!el) return;
    const text = toolActivityOf(segment, line, contextConfig());
    if (el.textContent !== text) el.textContent = text;
    el.toggleAttribute('hidden', !text);
}

/**
 * The name the row shows: the label the app declared (`registerToolDisplay`), else the
 * tool-line provider's, else the identifier — the app's wire format, which core never turns
 * into words on its own. A label that throws or says nothing costs the row its label, not
 * its render.
 */
function nameOf(segment: AparteToolCallSegment, line: AparteToolLine | undefined): { text: string; isLabel: boolean } {
    return toolNameOf(segment, contextConfig(), line);
}

/** The row's glyph: the display's icon key, else the tool-line provider's, when the icon provider knows it; else `subagent` or `tool`. */
function iconOf(segment: AparteToolCallSegment, line: AparteToolLine | undefined): string {
    const cfg = contextConfig();
    const key = cfg.getToolDisplay(segment.toolCall?.name ?? '')?.icon ?? line?.icon;
    return (key ? cfg.getIcon(key) : undefined) || cfg.getIcon('subagent' in segment && segment.subagent ? 'subagent' : 'tool');
}

/**
 * Whether the row is the quiet line, a person's: the default, unless the tool's display
 * says `quiet: false` — an agent's row, with its spinner and its "Done".
 */
const isQuiet = (segment: AparteToolCallSegment): boolean =>
    contextConfig().getToolDisplay(segment.toolCall?.name ?? '')?.quiet ?? true;

/**
 * Waiting its turn: in its step (`segment.queued`, live), or behind a paused server run's call
 * (`deferred.reason === 'queued'`, saved with the conversation, so a reload reads it too). Only
 * while it is pending.
 */
const isQueued = (segment: AparteToolCallSegment): boolean =>
    (segment.status ?? 'pending') === 'pending' && (segment.queued === true || segment.deferred?.reason === 'queued');

/**
 * What the row shows of its state, quiet or not — one answer for `render`, `update` and
 * `relabel`, so the three cannot disagree. The default, quiet row: the label shimmers while
 * it runs, and the word for "running" and "done" leaves the screen (the label's tense says
 * it) but stays for a screen reader. An agent's row (`quiet: false`): the spinner while it
 * runs and every word. A wait, a refusal, a failure and a stop show on both: those a person
 * must know — a call queued behind another included, which is not running yet: no motion,
 * and its word shown.
 */
function quietOf(segment: AparteToolCallSegment): { shimmer: boolean; spinner: boolean; stateHidden: boolean } {
    const status = segment.status ?? 'pending';
    const quiet = isQuiet(segment);
    const running = status === 'pending' && !isQueued(segment);
    return {
        shimmer: quiet && running,
        spinner: !quiet && running,
        stateHidden: quiet && (running || status === 'resolved'),
    };
}

/** Apply `quietOf` to a row already drawn. */
function setQuiet(element: Element, segment: AparteToolCallSegment): void {
    const quiet = quietOf(segment);
    // The row's own mark too: a display that gains or drops `quiet` while its bubble
    // streams is patched before the bubble's redraw, and the chevron and the target's font
    // read this attribute.
    element.toggleAttribute('data-quiet', isQuiet(segment));
    element.toggleAttribute('data-queued', isQueued(segment));
    // `hidden`, not a CSS-only rule: an attribute is a real DOM state a test can read, and
    // jsdom has no layout to ask. Same treatment as the cancel button.
    element.querySelector('.aparte-tool-spinner')?.toggleAttribute('hidden', !quiet.spinner);
    element.querySelector('.aparte-tool-name')?.classList.toggle('aparte-shimmer', quiet.shimmer);
    element.querySelector('.aparte-tool-state')?.classList.toggle('aparte-sr-only', quiet.stateHidden);
}

/** Write the name into its container: a label function may read the status, so `update` calls it too. */
function setName(element: Element, segment: AparteToolCallSegment, line: AparteToolLine | undefined): void {
    const el = element.querySelector('.aparte-tool-name');
    if (!el) return;
    const { text, isLabel } = nameOf(segment, line);
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('aparte-tool-name--label', isLabel);
}

/**
 * What a row opens elsewhere (`AparteToolLine.open`), from the provider's latest answer: read
 * at the click, so the callback is the one of the last draw, update or relabel.
 */
const opens = new WeakMap<Element, AparteToolLineOpen>();

/** The provider's `open`, when it is one: a label and a callback. */
function openOf(line: AparteToolLine | undefined): AparteToolLineOpen | undefined {
    const open = line?.open;
    return open && typeof open.onOpen === 'function' ? open : undefined;
}

/** The row's own marks for `open`: a stylesheet reads them, and so does the reader. */
function openAttrs(line: AparteToolLine | undefined): string {
    const open = openOf(line);
    return open ? ` data-opens${open.current ? ' data-current' : ''}` : '';
}

/** What the Open button wears of the chat's kit. */
const openClass = (): string => roleClass(contextConfig(), 'button', 'root', { icon: 'maximize', iconOnly: true, size: 'sm' });

/**
 * The Open button: one glyph, named by the provider. A function so its escaping exemption
 * sits on a declaration line, as `pillMarkup`'s do.
 */
function openMarkup(line: AparteToolLine | undefined): string {
    const open = openOf(line);
    if (!open) return '';
    const label = escapeAttr(typeof open.label === 'string' ? open.label.trim() : '');
    const dress = escapeAttr(openClass());
    const icon = contextConfig().getIcon('maximize');  // safe-text: the icon provider's SVG — the same contract as getIcon, where escaping would print the source
    return `<button type="button" class="${dress} aparte-tool-open" data-aparte-part="open" aria-label="${label}" title="${label}"${open.current ? ' aria-current="true"' : ''}>${icon}</button>`;
}

/**
 * Follow the provider's `open` on a row already drawn: the label, the mark, and — on an
 * update, never a relabel, which adds no node — the button itself. A relabel follows the kit.
 */
function setOpen(row: Element, line: AparteToolLine | undefined, structural: boolean): void {
    const open = openOf(line);
    // In the line of a row with nothing behind it; beside the disclosure of one with a detail,
    // whose shape `update` settles (it rebuilds the row when the button comes or goes).
    const lineEl = row.querySelector(':scope > .aparte-tool-line');
    let button = row.querySelector<HTMLElement>(':scope > :is(.aparte-tool-line, .aparte-tool-open-slot) > .aparte-tool-open');
    if (open) opens.set(row, open);
    else opens.delete(row);
    if (structural && lineEl && !!open !== !!button) {
        if (button) {
            button.remove();
            button = null;
        } else {
            const tpl = document.createElement('template');
            tpl.innerHTML = openMarkup(line);
            button = tpl.content.firstElementChild as HTMLElement;
            lineEl.insertBefore(button, lineEl.querySelector(':scope > .aparte-tool-activity'));
        }
    }
    row.toggleAttribute('data-opens', !!open && !!button);
    row.toggleAttribute('data-current', !!open?.current && !!button);
    if (!open || !button) return;
    if (!structural) redress(button, 'aparte-tool-open', openClass());
    const label = typeof open.label === 'string' ? open.label.trim() : '';
    if (button.getAttribute('aria-label') !== label) {
        button.setAttribute('aria-label', label);
        button.title = label;
    }
    if (open.current) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
}

const wiredOpen = new WeakSet<Element>();

/**
 * One listener per row. The button opens; on a row with nothing behind it, so does a click
 * anywhere on its line (not one that ends a text selection). On a row with a disclosure the
 * summary toggles the disclosure and only the button opens: it stands outside the summary, so
 * one click never means both. A row nested in this one's detail (a sub-agent's own) answers
 * its own clicks.
 */
function wireOpen(row: HTMLElement): void {
    if (wiredOpen.has(row)) return;
    wiredOpen.add(row);
    row.addEventListener('click', (event) => {
        const open = opens.get(row);
        const target = event.target as Element | null;
        if (!open || !target?.closest || target.closest('.aparte-segment-tool-call') !== row) return;
        if (!target.closest('.aparte-tool-open')) {
            if (disclosureOf(row) || target.closest('.aparte-tool-line')?.parentElement !== row) return;
            if (row.ownerDocument.getSelection?.()?.isCollapsed === false) return;
        }
        try {
            open.onOpen(row);
        } catch (err) {
            console.error('[aparte] a tool line\'s onOpen threw', err);
        }
    });
}

/**
 * The pill, as markup.
 *
 * A function and not an inline template, so its escaping exemption can sit on a
 * DECLARATION line. Inline, the `//` comment the guard reads landed INSIDE the template
 * literal and rendered as visible text in the bubble — the exact trap this file's
 * `getStyles` block warns about, walked into one edit later.
 */
function pillMarkup(segment: AparteToolCallSegment, line: AparteToolLine | undefined, withOpen = true): string {
    const badge = stateBadge(segment);  // safe-text: escaped locale text plus the icon provider's SVG — the same contract as getIcon, where escaping would print the source
    const icon = iconOf(segment, line);  // safe-text: the icon provider's SVG — the same contract as getIcon, where escaping would print the source
    const target = toolTarget(segment, line);
    const activity = toolActivityOf(segment, line, contextConfig());
    const note = noteOf(segment, line);
    const name = nameOf(segment, line);
    const quiet = quietOf(segment);
    // In the line only: a summary is a button, and a button inside it is no button of its own.
    const open = withOpen ? openMarkup(line) : '';  // safe-text: markup built by openMarkup, whose own interpolations are each escaped or marked there
    return `
                <span class="aparte-tool-label">
                    <span class="aparte-tool-icon">${icon}</span>
                    <span class="aparte-tool-name${name.isLabel ? ' aparte-tool-name--label' : ''}${quiet.shimmer ? ' aparte-shimmer' : ''}">${escapeHtml(name.text)}</span>
                    <span class="aparte-tool-target${target.isWords ? ' aparte-tool-target--words' : ''}"${target.text ? '' : ' hidden'}>${escapeHtml(target.text)}</span>
                </span>
                <span class="aparte-spinner aparte-tool-spinner" aria-hidden="true"${quiet.spinner ? '' : ' hidden'}></span>
                <span class="aparte-tool-state${quiet.stateHidden ? ' aparte-sr-only' : ''}">${badge}</span>
                <span class="aparte-tool-note"${note ? ` title="${escapeAttr(note)}"` : ' hidden'}>${escapeHtml(note)}</span>${open}
                <span class="aparte-tool-activity"${activity ? '' : ' hidden'}>${escapeHtml(activity)}</span>`;
}

/**
 * A call that draws nothing — hidden by its display, or drawn as nothing by its renderer.
 *
 * Still an element, empty and `hidden`, with the row's identity: updates find their row by
 * id, and an empty render made every one of them miss and rebuild the whole message,
 * closing whatever the reader had opened. The call itself stays in the message and in the
 * model's history; only its row is empty.
 */
function placeholderMarkup(segment: AparteToolCallSegment): string {
    return `<div class="aparte-segment aparte-segment-tool-call" data-segment-id="${escapeHtml(segment.id)}" data-status="${escapeAttr(segment.status ?? 'pending')}" data-tool-call-id="${escapeAttr(segment.toolCall?.id ?? '')}" data-tool-name="${escapeAttr(segment.toolCall?.name ?? 'tool')}" hidden></div>`;
}

const isPlaceholder = (element: Element): boolean =>
    (element as HTMLElement).hidden && element.classList.contains('aparte-segment-tool-call') && element.childElementCount === 0;

/**
 * The registered tool renderer that drew each row, recorded when the row is set up.
 *
 * An update, a relabel and the cleanup go to THAT renderer, not to whichever is registered
 * now: one registered (or dropped) since the row was drawn has never seen this markup, and
 * handing it the element patched someone else's markup — or core's own row — with
 * selectors that are not there.
 */
const drawnBy = new WeakMap<Element, AparteToolRenderer>();

/**
 * The registered renderer behind a row — the one that drew it, or the one that chose to draw
 * nothing (its placeholder). What the bubble compares with the registry to know whether the
 * row must be drawn again: a single record, kept here, rather than a second lookup. Internal
 * to core: not exported from the package.
 */
const behind = new WeakMap<Element, AparteToolRenderer>();

export function toolRendererThatDrew(element: Element): AparteToolRenderer | null {
    return behind.get(element) ?? null;
}

/**
 * Who drew `element`: the renderer recorded for it, else — a row rendered and handed over
 * without `setup` (not the bubble's path, which always sets up) — the registered renderer
 * if the element is not core's own row or its placeholder, as before the record existed.
 */
function drawerOf(element: Element, current: AparteToolRenderer | null): AparteToolRenderer | null {
    const recorded = drawnBy.get(element);
    if (recorded) return recorded;
    return element.classList.contains('aparte-segment-tool-call') ? null : current;
}

/**
 * Core's own row, the line and what is behind it, once a hide and a registered renderer
 * have been ruled out. `behind` comes from the caller so the app's `details` is asked once
 * per draw: `update` has already asked it when it decides to rebuild.
 */
function drawDefault(segment: AparteToolCallSegment, behind: Behind, line: AparteToolLine | undefined): HTMLElement | string {
    const name = segment.toolCall?.name ?? 'tool';
    const status = segment.status ?? 'pending';
    const toolCallId = segment.toolCall?.id ?? '';

    // Status/tool glyphs come from the icon provider (fallbacks: ✓ / ✕ / 🔧)
    // so icon packs and skins restyle the pill like everything else.
    /*
     * The pill's variable parts get STABLE containers, always present.
     *
     * `update` has to patch this in place — see its own comment — and it cannot
     * patch an element that is absent on one status and present on the next. So the
     * spinner is always in the DOM and CSS shows it only while `pending`, and the
     * status slot is one element whose CONTENT is the waiting label or the glyph.
     */
    const pill = pillMarkup(segment, line);  // safe-text: markup built by pillMarkup, whose own interpolations are each escaped or marked there
    // The quiet line, for a stylesheet: the target in the chat's font, the chevron at the end.
    // And a call waiting its turn, which runs nothing yet.
    const quiet = (isQuiet(segment) ? ' data-quiet' : '') + (isQueued(segment) ? ' data-queued' : '');
    // The marks of a line that opens elsewhere: fixed attribute names, no value of the provider's.
    const opensAt = openAttrs(line);
    const toggle = contextConfig().getIcon('expand');  // safe-text: the icon provider's SVG — the same contract as every other getIcon in this file, where escaping would print the source

    /*
     * What went IN and what came OUT, behind a disclosure.
     *
     * The pill named the tool and showed nothing else — not the arguments the model
     * chose, not the result it got — while the segment carried both the whole time.
     * Missing presentation, not missing data. Every comparable kit shows them:
     * AI Elements has `ToolInput` / `ToolOutput` inside a collapsible `Tool`,
     * assistant-ui has `ToolFallback.Args` / `.Result`.
     *
     * COLLAPSED by default, including while the loop waits for a decision. The
     * `thinking` block stays closed while it is being produced — the most live
     * moment there is — so a tool call has no stronger claim to unroll itself. An
     * app that shows a developer what the agent did opens them the way reasoning is
     * opened: the segment's `collapsed` (a segment default), or the tool's display.
     *
     * A `<details>` only when there IS something behind it: a disclosure that
     * reveals nothing is an affordance that lies (ratified decision #8), and a tool
     * with no arguments and no result yet has nothing to reveal — nor one whose
     * display asks for nothing, the line alone for a reader who should not be one
     * click from raw JSON.
     */
    const input = behind.kind === 'parts' ? describeInput(segment) : '';
    const outcome = behind.kind === 'parts' ? outcomeOf(segment) : null;
    if (behind.kind === 'none' || (behind.kind === 'parts' && !input && !outcome)) {
        return `
        <div class="aparte-segment aparte-segment-tool-call" data-segment-id="${escapeHtml(segment.id)}" data-status="${escapeAttr(status)}" data-tool-call-id="${escapeAttr(toolCallId)}" data-tool-name="${escapeAttr(name)}"${quiet}${opensAt}><div class="aparte-tool-line">${pill}</div>
        </div>
    `;
    }

    const cfg = contextConfig();
    const copy = copyButtonMarkup('aparte-tool-copy');  // safe-text: markup built by copyButtonMarkup, whose own interpolations are each escaped or marked there
    // Closed unless asked: the segment's own `collapsed` (a segment default reaches it
    // at insertion), else the tool's display. Read here only — `update` never forces it.
    const open = segment.collapsed !== undefined ? !segment.collapsed : cfg.getToolDisplay(name)?.open === true;
    /*
     * A line that opens elsewhere keeps its Open button OUT of the summary. A summary is the
     * disclosure's button: a control inside it is not one of its own (its label merges into
     * the summary's name, and a screen reader cannot reach it), and its click was the
     * summary's too. Nor can it sit beside the summary inside the `<details>`: that is the
     * disclosure's content, not drawn while it is closed. So the row wraps its disclosure and
     * the button stands beside it, placed at the end of the summary's line by the stylesheet.
     * Without `open` the row is the `<details>` itself, as it always was.
     */
    const openButton = openMarkup(line);  // safe-text: markup built by openMarkup, whose own interpolations are each escaped or marked there
    const disclosure = openButton ? `<details class="aparte-tool-disclosure"${open ? ' open' : ''}>` : '';  // safe-text: a fixed tag, its one attribute a literal
    const rowStart = openButton
        ? `<div class="aparte-segment aparte-segment-tool-call" data-segment-id="${escapeHtml(segment.id)}" data-status="${escapeAttr(status)}" data-tool-call-id="${escapeAttr(toolCallId)}" data-tool-name="${escapeAttr(name)}"${quiet}${opensAt}>${disclosure}`
        : `<details class="aparte-segment aparte-segment-tool-call" data-segment-id="${escapeHtml(segment.id)}" data-status="${escapeAttr(status)}" data-tool-call-id="${escapeAttr(toolCallId)}" data-tool-name="${escapeAttr(name)}"${quiet}${opensAt}${open ? ' open' : ''}>`;
    // The slot is the summary's first line again, beside it: the button is centred on it there.
    const rowEnd = openButton ? `</details><span class="aparte-tool-open-slot">${openButton}</span></div>` : '</details>';
    const summaryPill = pillMarkup(segment, line, false);  // safe-text: markup built by pillMarkup, whose own interpolations are each escaped or marked there
    if (behind.kind === 'body') {
        // The app's own detail, which may be an element: the row is built as one so
        // nothing of it goes through a string.
        const tpl = document.createElement('template');
        tpl.innerHTML = `
        ${rowStart}
            <summary class="aparte-tool-summary"><span class="aparte-tool-toggle">${toggle}</span>${summaryPill}</summary>
            <div class="aparte-tool-detail" data-details="app"></div>
        ${rowEnd}`.trim();
        const row = tpl.content.firstElementChild as HTMLElement;
        setBody(row, behind.body);
        return row;
    }
    return `
        ${rowStart}
            <summary class="aparte-tool-summary"><span class="aparte-tool-toggle">${toggle}</span>${summaryPill}</summary>
            <div class="aparte-tool-detail">
                ${input ? `
                <div class="aparte-tool-part" data-part="input">
                    <div class="aparte-tool-part-head"><span class="aparte-tool-part-label">${escapeHtml(cfg.t('toolInput'))}</span>${copy}</div>
                    <div class="aparte-tool-part-body" role="region" tabindex="0" aria-label="${escapeAttr(cfg.t('toolInput'))}"><pre><code>${escapeHtml(input)}</code></pre></div>
                </div>` : ''}
                ${outcome ? `
                <div class="aparte-tool-part" data-part="output">
                    <div class="aparte-tool-part-head"><span class="aparte-tool-part-label">${escapeHtml(cfg.t(outcome.key))}</span>${copy}</div>
                    <div class="aparte-tool-part-body" role="region" tabindex="0" aria-label="${escapeAttr(cfg.t(outcome.key))}"><pre><code>${escapeHtml(outcome.text)}</code></pre></div>
                </div>` : ''}
            </div>
        ${rowEnd}
    `;
}

export const toolCallRenderer: AparteSegmentRenderer<AparteToolCallSegment> = {
    type: 'tool_call',
    render: (segment) => {
        const name = segment.toolCall?.name ?? 'tool';

        /*
         * A tool waiting for a person is a STATE of the pill now, not a control.
         *
         * The Allow / Deny buttons were here, and they were the only decision
         * surface in the whole library that lived in the transcript. They are at the
         * composer now, which is where every other request for the user already went —
         * so this is the ANCHOR: the thing you scroll to, and the thing the panel is
         * about. Nothing clickable, no role, no tab stop, no pointer (ratified decision
         * #8: an undeclared affordance is not half-rendered either).
         *
         * It also fixes a defect by construction rather than by guarding: a segment
         * restored from storage used to repaint live buttons wired to a listener that
         * had gone with the page.
         *
         * And removing the branch un-shadows a seam that was said to be missing. It ran
         * BEFORE the per-tool renderer lookup below, so `registerToolRenderer` could
         * never draw anything while a tool awaited approval. The lookup is now first,
         * and a tool renders its own surface at every status.
         */
        if (contextConfig().isToolHidden(name)) return placeholderMarkup(segment);
        const customRenderer = contextConfig().getToolRenderer(name);
        if (customRenderer) {
            // Its stylesheet, here as well as on the live path: this is what runs when a
            // stored conversation is re-rendered, and nothing replays `tool-start` for
            // history. Idempotent, keyed by renderer.
            injectToolRendererStyles(name, customRenderer);
            // Drawing nothing hides the call, the same element as a display's `hidden`
            // — it used to bring back the default row here while the live path dropped
            // the call, so a reload showed what the live chat had hidden.
            const out = customRenderer.render(segment);
            if (out instanceof HTMLElement) { drawnBy.set(out, customRenderer); behind.set(out, customRenderer); }
            return out || placeholderMarkup(segment);
        }

        const line = toolLineOf(segment, contextConfig());
        return drawDefault(segment, behindOf(segment, line), line);
    },
    /**
     * The pill's glyphs, and the label it wears while a person is deciding.
     *
     * The two highest-stakes strings in the library — the approval labels — are no
     * longer here: they are on the panel, which relabels itself. This still matters
     * though, because the request the pill describes stays open for as long as
     * somebody takes to decide, which is exactly long enough for a language switch.
     *
     * No child node is added or removed, per the relabel contract.
     */
    relabel: (element, segment) => {
        if (isPlaceholder(element)) return;
        const cfg = contextConfig();
        // A registered renderer owns its markup, so none of the selectors below exist
        // in it; its own `relabel` — when it declares one — is the only thing that can
        // re-read the locale for it.
        const custom = drawerOf(element, cfg.getToolRenderer(segment.toolCall?.name) ?? null);
        if (custom) {
            custom.relabel?.(element, segment);
            return;
        }
        // The provider is asked again: its words are in the reader's language too.
        const line = toolLineOf(segment, cfg);
        const icon = element.querySelector('.aparte-tool-icon');
        if (icon) icon.innerHTML = iconOf(segment, line);
        setName(element, segment, line);
        setTarget(element, segment, line);
        setActivity(element, segment, line);
        setNote(element, segment, line);
        setOpen(element, line, false);
        // The part labels are locale text too; the parts themselves stay (relabel adds none).
        const inputLabel = element.querySelector('[data-part="input"] .aparte-tool-part-label');
        if (inputLabel) inputLabel.textContent = cfg.t('toolInput');
        element.querySelector('[data-part="input"] .aparte-tool-part-body')?.setAttribute('aria-label', cfg.t('toolInput'));
        const outcome = outcomeOf(segment);
        const outputLabel = element.querySelector('[data-part="output"] .aparte-tool-part-label');
        if (outputLabel && outcome) outputLabel.textContent = cfg.t(outcome.key);
        if (outcome) element.querySelector('[data-part="output"] .aparte-tool-part-body')?.setAttribute('aria-label', cfg.t(outcome.key));
        for (const button of element.querySelectorAll<HTMLElement>('.aparte-tool-copy')) relabelCopyButton(button, 'aparte-tool-copy');
        // An app's detail may hold words in the reader's language too: its function is
        // asked again, and what it draws now is written into the nodes already there.
        const appDetail = appDetailOf(element);
        if (appDetail) {
            const behind = behindOf(segment, line, element);
            if (behind.kind === 'body') relabelBody(appDetail, behind.body);
        }
        // Through `stateBadge`, which is the whole point of it existing.
        //
        // This used to rebuild the badge by hand as the ICON ALONE, so any config change
        // — `setLocale`, `setIconProvider`, `registerTool`, `reset()`, anything that
        // calls `_notify()` — permanently deleted the localized state word that
        // `stateBadge` renders beside it. "✓ Done" became "✓", and `pending`'s "Running"
        // became empty. Four of five statuses regressed; only `awaiting-approval`
        // survived, because a second line below re-wrote it.
        //
        // Which is exactly what `stateBadge`'s own docblock says it prevents: "One
        // function so `render` and `update` cannot disagree". `relabel` was never folded
        // in. It is now, so there is no third spelling of the badge to keep in step —
        // and the approval-waiting special case goes with it, since `stateBadge` already
        // returns the localized `approvalWaiting` for that status.
        const statusEl = element.querySelector('.aparte-tool-state');
        if (statusEl) statusEl.innerHTML = stateBadge(segment);
        setQuiet(element, segment);
    },
    /**
     * Patch in place. NEVER re-render, and never touch `open`.
     *
     * Without an `update` the bubble replaces the element wholesale — and a tool call
     * changes status several times per turn, so a disclosure the reader opened would
     * slam shut under them every time. The same rule the reasoning block has, for the
     * same reason: `collapsed` is honoured only when an update explicitly carries it.
     *
     * The one case that cannot be patched is a change of ELEMENT: a call that had
     * neither arguments nor a result rendered as a plain pill, and gaining a result
     * makes it a `<details>`. That falls back to a rebuild, which costs nothing because
     * there was no disclosure to lose.
     */
    update: (element, segment) => {
        const status = segment.status ?? 'pending';
        const hidden = contextConfig().isToolHidden(segment.toolCall?.name ?? 'tool');
        // A hidden call stays hidden: its placeholder only follows the status.
        if (hidden && isPlaceholder(element)) {
            setStatus(element, status);
            return;
        }
        /*
         * Three cases this cannot patch, and each rebuilds instead.
         *
         * A registered tool renderer owns the WHOLE markup, so none of the selectors
         * below exist in it — patching would fail silently and that segment would
         * simply stop updating. Before this file had an `update` at all, the bubble
         * rebuilt on every change, which re-invoked their render; a rebuild keeps that
         * behaviour exactly.
         *
         * And a change of ELEMENT: a call with neither arguments nor a result renders
         * as a plain pill, and gaining either makes it a `<details>`. Nothing is lost
         * there — there was no disclosure to keep open.
         *
         * And a change of what is BEHIND the line, the app's detail for core's parts or
         * the other way: patched, the parts would be written around the app's markup.
         * That happens when a display gains or drops `details` while a turn is still
         * streaming, before the bubble redraws.
         */
        // The renderer that DREW this row, and the one in effect now. They differ when one
        // was registered or dropped since; the row is then rebuilt by the current one.
        const custom = hidden ? null : (contextConfig().getToolRenderer(segment.toolCall?.name) ?? null);
        const drawn = isPlaceholder(element) ? null : drawerOf(element, custom);
        // A registered renderer that declares `update` owns the patch — a mounted
        // preview or an opened disclosure in its markup survives the change. One
        // that does not is rebuilt, as it always was.
        // Never on a placeholder: it is not the renderer's markup, and a call it drew as
        // nothing may draw something now — a rebuild asks it.
        if (drawn && drawn === custom && drawn.update && !isPlaceholder(element)) {
            drawn.update(element, segment);
            return;
        }
        const rebuild = (out: HTMLElement | string): HTMLElement | null => {
            // A `<template>`, not the bubble's own converter: this file is a renderer
            // and must not import from the component that consumes it.
            const tpl = document.createElement('template');
            tpl.innerHTML = typeof out === 'string' ? out.trim() : '';
            const rebuilt = (typeof out === 'string' ? tpl.content.firstElementChild : out) as HTMLElement | null;
            if (rebuilt) {
                // The bubble stamps a renderer's root on its own render; this path must too,
                // or the next update misses the row and the whole bubble is drawn again.
                if (!rebuilt.hasAttribute('data-segment-id')) rebuilt.setAttribute('data-segment-id', segment.id);
                // This row is replaced HERE, not by the bubble: what drew it cleans up first
                // (the bubble follows the new element and cleans that one up when it goes).
                toolCallRenderer.cleanup?.(element, segment);
                element.replaceWith(rebuilt);
                toolCallRenderer.setup?.(rebuilt, segment);
            }
            return rebuilt;
        };
        if (custom || drawn || hidden || isPlaceholder(element)) {
            rebuild(toolCallRenderer.render(segment));
            return;
        }
        // Asked here, past the hide and the renderer, so an app's `details` is never asked
        // for a call it cannot draw — and once: a rebuild draws with this same answer.
        const line = toolLineOf(segment, contextConfig());
        const behind = behindOf(segment, line, element);
        const input = behind.kind === 'parts' ? describeInput(segment) : '';
        const outcome = behind.kind === 'parts' ? outcomeOf(segment) : null;
        const wantsDetail = behind.kind === 'body' || !!input || !!outcome;
        const holdsAppDetail = !!appDetailOf(element);
        const disclosure = disclosureOf(element);
        // A row with a detail and an Open button wraps its disclosure (see `drawDefault`): the
        // button coming or going is a change of shape too. What the reader opened is kept.
        const wrapped = !!disclosure && disclosure !== element;
        if (wantsDetail !== !!disclosure || (wantsDetail && (behind.kind === 'body') !== holdsAppDetail)
            || (wantsDetail && wrapped !== !!openOf(line))) {
            const wasOpen = disclosure?.open;
            const now = rebuild(drawDefault(segment, behind, line));
            const next = now && wasOpen !== undefined ? disclosureOf(now) : null;
            if (next && wasOpen !== undefined) next.open = wasOpen;
            return;
        }

        setStatus(element, status);
        const badge = element.querySelector('.aparte-tool-state');
        if (badge) {
            // Read back as the page writes it, or the same badge drawn again would start its spinner over.
            const now = document.createElement('template');
            now.innerHTML = stateBadge(segment);  // safe-text: stateBadge() escapes the one word it interpolates
            if (now.innerHTML !== badge.innerHTML) badge.replaceChildren(now.content);
        }
        setQuiet(element, segment);
        setName(element, segment, line);
        setTarget(element, segment, line);
        setActivity(element, segment, line);
        setNote(element, segment, line);
        setOpen(element, line, true);

        if (behind.kind === 'body') {
            setBody(element, behind.body);
            return;
        }
        setPart(element, 'input', input, 'toolInput');
        setPart(element, 'output', outcome?.text ?? '', outcome?.key ?? 'toolOutput');
        highlightParts(element);
    },
    setup: (element, segment) => {
        // Set up right after `render`, so the renderer in effect now is the one behind the
        // row: remembered for its updates, its relabels and its cleanup.
        const hidden = contextConfig().isToolHidden(segment.toolCall?.name ?? 'tool');
        const customRenderer = hidden ? undefined : contextConfig().getToolRenderer(segment.toolCall?.name);
        if (customRenderer) behind.set(element, customRenderer);
        if (isPlaceholder(element)) return;
        // A line that opens elsewhere: its button, from the provider's answer of this draw.
        if (!customRenderer) {
            setOpen(element, toolLineOf(segment, contextConfig()), false);
            wireOpen(element);
        }
        // The other control of ours is each part's copy button. The approval buttons that
        // used to be wired here dispatched `aparte-tool-decision`; the decision is
        // answered at the composer now, and the transcript holds no decision control.
        wireParts(element);
        highlightParts(element);
        if (customRenderer) drawnBy.set(element, customRenderer);
        customRenderer?.setup?.(element, segment);
    },
    /**
     * The row leaves for good: the registered renderer that drew it, if any, cleans up. A
     * cleanup that throws is reported and goes no further: the row is replaced or removed
     * all the same, and the stream that caused it is not interrupted.
     */
    cleanup: (element, segment) => {
        behind.delete(element);
        const custom = drawnBy.get(element);
        if (!custom) return;
        drawnBy.delete(element);
        try {
            custom.cleanup?.(element, segment);
        } catch (err) {
            console.error('[aparte] a tool renderer\'s cleanup threw', err);
        }
    },
    // CSS lives in styles/segment/ — see that folder for why a
    // built-in's rules belong there. `getStyles` stays for a CONSUMER's renderer, which
    // has no other way onto the page.
    getStyles: () => ''
};
