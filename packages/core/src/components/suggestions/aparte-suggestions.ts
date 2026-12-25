import { resolveConfig } from '../../config/index.js';
import { buttonBox } from '../../roles/box.js';
import { mountButton, releaseRoles, type RoleHandle } from '../../roles/index.js';
import type { AparteComposer } from '../composer/aparte-composer.js';
import { chatBoundaryOf } from '../../utils/chat-boundary.js';
import { isTranscriptEmpty } from '../../utils/transcript.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { chatIdOf, dispatchChatEvent } from '../../interop/chat-events.js';
import type { AparteChatScoped } from '../../interop/chat-events.js';
import { visibleReply } from './suggestion-blocks.js';

/**
 * One prompt starter: the text sent, or a visible label over a longer prompt.
 *
 * A string is both. The object form is for the case every welcome screen has —
 * "Write a haiku" on the chip, "Write a haiku about web components." in the request.
 */
export type AparteSuggestion = string | { label: string; prompt?: string };

/** Detail of `aparte-suggestion`: what was shown and what will be sent. */
export interface AparteSuggestionEventDetail extends AparteChatScoped {
    label: string;
    prompt: string;
}

const isSuggestion = (value: unknown): value is AparteSuggestion =>
    typeof value === 'string'
    || (typeof value === 'object' && value !== null && typeof (value as { label?: unknown }).label === 'string');

/**
 * The `suggestions` JSON, from wherever it came: the attribute, or the property when a
 * framework hands the same string to the setter. One parse, so the two channels the
 * docblock calls equivalent actually are.
 */
const parseSuggestions = (raw: string): AparteSuggestion[] => {
    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter(isSuggestion) : [];
    } catch {
        console.warn('[aparte-suggestions] `suggestions` is not a JSON array. Use ["…"] or [{"label": "…", "prompt": "…"}].');
        return [];
    }
};

const labelOf = (s: AparteSuggestion): string => (typeof s === 'string' ? s : s.label);
const promptOf = (s: AparteSuggestion): string => (typeof s === 'string' ? s : (s.prompt ?? s.label));

/**
 * Prompt starters — a row of suggested prompts a reader clicks instead of typing.
 *
 * Every chat product opens on three or four of these. This element is that pattern
 * done once, wearing the button recipe.
 *
 * A click goes THROUGH the composer — `setValue()` then `submit()` — never a synthetic
 * `aparte-send`. The composer's `submit()` is where every gate lives (disabled, already
 * streaming, `requireModelSelection`), and a chip that bypassed them could send a
 * request with an empty model id while the composer was visibly greyed out. So the
 * element needs a composer: the nearest `<aparte-composer>` ancestor, else the one
 * serving the chat named by `target`, else the first one in the document.
 *
 * Core honours the click alone, so it is live by default. `aparte-suggestion` fires first and is cancelable — `preventDefault()`
 * leaves the composer untouched, for an app that wants the prompt for itself.
 *
 * It declares no custom property of its own: the gap comes from the global
 * `--aparte-space-*` tokens and the chips from the `aparte-btn` recipe, so it inherits
 * a theme rather than exposing knobs to re-set.
 *
 * @element aparte-suggestions
 *
 * @attr {string} suggestions - The starters, as a JSON array: strings, or
 *     `{ "label", "prompt" }` objects when the visible label and the sent text differ.
 *     The `suggestions` PROPERTY takes the same shape without the JSON.
 * @attr {string} mode - `send` (default): the click fills the composer and submits.
 *     `fill`: the click fills the composer and focuses it, so the reader edits first.
 * @attr {boolean} empty-only - Shows the row only while the conversation it serves is
 *     empty: hidden (`hidden`) once a message is in its transcript or on its way — a
 *     thread being loaded counts — and shown again when the transcript is cleared, by a
 *     new chat for instance. The composer's send hides it at once, before its message
 *     lands. The element sets and lifts `hidden` itself and never lifts one you set.
 *     With no transcript to read — a composer outside any chat — the first send hides it
 *     until the attribute is removed.
 * @attr {boolean} answers - Shows the replies the LAST message offered instead of fixed
 *     starters: a code block in language `suggestions` in that answer
 *     (`setupSuggestionBlocks`), e.g. the
 *     free times a booking bot proposes. Written by the model, so a reply sends what its chip
 *     shows: its label, never a `prompt`. Empty until an answer offers some, emptied the
 *     moment a message is sent, and when the last message is the person's.
 * @attr {string} target - The id of the `<aparte-chat>` whose composer should receive
 *     the click, when the element is not inside that composer.
 * @attr {boolean} data-empty - Reflected BY the element while it has no suggestion to
 *     show; the stylesheet hides it then. Read-only, do not set it yourself.
 *
 * @fires {CustomEvent<AparteSuggestionEventDetail>} aparte-suggestion - A starter was
 *     clicked. Bubbles, and is cancelable: `preventDefault()` stops the composer from
 *     being filled or submitted.
 *
 * @example
 * <!-- The starters sit above the input, inside the composer; a click fills and sends. -->
 * <aparte-composer>
 *   <aparte-suggestions empty-only
 *     suggestions='["What is aparté?", {"label": "Write a haiku", "prompt": "Write a haiku about web components."}]'>
 *   </aparte-suggestions>
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 */
export class AparteSuggestions extends HTMLElement {
    static get observedAttributes(): string[] {
        return ['suggestions', 'target', 'empty-only', 'answers'];
    }

    private _suggestions: AparteSuggestion[] = [];
    private _composer: AparteComposer | null = null;

    /** The viewport of the chat this row serves, while `empty-only` follows it. */
    private _transcript: Element | null = null;
    private _transcriptObserver: MutationObserver | null = null;
    /** The composer sent since the transcript was last seen empty. */
    private _sent = false;
    private _wasEmpty = true;
    /** `hidden` was written by this element, so it is this element's to lift. */
    private _hidOwn = false;

    /*
     * `empty-only` follows the transcript: shown while it is empty, hidden once it has
     * messages, so a restored thread (nothing sent yet) has no starters on top of it
     * and a new chat brings them back. The send is the other half, because it comes first — the row
     * hides on the click rather than a frame later when the bubble lands — and because
     * it is all there is to read when the messages are not `<aparte-chat-bubble>`s
     * (a wrapper's `renderBubble`) or there is no transcript at all. A transcript seen
     * going from full to empty is a new conversation, which forgets the send.
     */
    private _onSend = (): void => {
        // The replies an answer offered are for that answer: gone the moment one is sent.
        if (this.hasAttribute('answers')) this._showAnswers([]);
        if (!this.hasAttribute('empty-only')) return;
        // A composer built after this element had no chat around it yet at connection.
        if (!this._transcript) this._watchTranscript();
        this._sent = true;
        this._applyEmptyOnly();
    };

    private _applyEmptyOnly = (): void => {
        const empty = this._transcript ? isTranscriptEmpty(this._transcript) : true;
        if (empty && !this._wasEmpty) this._sent = false;
        this._wasEmpty = empty;
        this._setHidden(!empty || this._sent);
    };

    private _onConfigChange = (): void => {
        const row = this.querySelector('.aparte-suggestions');
        if (row) row.setAttribute('aria-label', this._groupLabel());
    };

    /** The starters. Setting it re-renders; the `suggestions` attribute is the JSON form. */
    get suggestions(): AparteSuggestion[] {
        return this._suggestions;
    }

    /**
     * Takes the array, or the JSON string the attribute documents.
     *
     * Both, because both arrive: React 19 and Svelte assign the PROPERTY whenever the
     * element has one of that name, so `<aparte-suggestions suggestions='[…]'>` — the
     * documented spelling, typed valid by both wrappers — reaches this setter as a
     * string while the attribute (and so `attributeChangedCallback`) is never written.
     */
    set suggestions(value: AparteSuggestion[] | string) {
        this._suggestions = typeof value === 'string'
            ? parseSuggestions(value)
            : Array.isArray(value) ? value.filter(isSuggestion) : [];
        if (this.isConnected) this._render();
    }

    connectedCallback(): void {
        if (this.hasAttribute('suggestions')) this._readAttribute();
        this._render();
        this._watchComposer();
        window.addEventListener('aparte-config-change', this._onConfigChange);
    }

    disconnectedCallback(): void {
        this._composer?.removeEventListener('aparte-send', this._onSend);
        this._composer = null;
        this._transcriptObserver?.disconnect();
        this._transcriptObserver = null;
        this._transcript = null;
        this._stopHolding();
        window.removeEventListener('aparte-config-change', this._onConfigChange);
        releaseRoles(this);
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
        if (previous === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (!this.isConnected) return;
        if (name === 'suggestions') {
            this._readAttribute();
            this._render();
        } else if (name === 'target') {
            this._watchComposer();
        } else if (name === 'answers') {
            this._watchTranscript();
        } else if (name === 'empty-only') {
            this._watchTranscript();
            if (!this.hasAttribute('empty-only')) {
                this._sent = false;
                this._setHidden(false);
            }
        }
    }

    private _groupLabel(): string {
        return resolveConfig(this).t('suggestionsLabel') || 'Suggested prompts';
    }

    private _parsed: string | null = null;

    /**
     * Parse the `suggestions` attribute once per value. The attribute callback and
     * `connectedCallback` both arrive for a parsed element, in an order the parser
     * decides; without this, an invalid value warned twice.
     */
    private _readAttribute(): void {
        const raw = this.getAttribute('suggestions');
        if (raw === null || raw === this._parsed) return;
        this._parsed = raw;
        this._suggestions = parseSuggestions(raw);
    }

    /**
     * The composer the click goes through, resolved the way the composer's own parts
     * resolve it — by ancestry first. Outside a composer, `target` names the chat and the
     * composer serving it is either inside that chat or points at it; the first composer
     * on the page is the last resort, so the one-chat page needs no attribute at all.
     */
    private _resolveComposer(): AparteComposer | null {
        const nearest = this.closest('aparte-composer');
        if (nearest) return nearest as AparteComposer;
        const target = this.getAttribute('target');
        if (target) {
            const scope = document.getElementById(target);
            const inside = scope?.querySelector('aparte-composer');
            if (inside) return inside as AparteComposer;
            for (const composer of document.querySelectorAll('aparte-composer[target]')) {
                if (composer.getAttribute('target') === target) return composer as AparteComposer;
            }
        }
        return document.querySelector('aparte-composer') as AparteComposer | null;
    }

    private _watchComposer(): void {
        this._composer?.removeEventListener('aparte-send', this._onSend);
        this._composer = this._resolveComposer();
        this._composer?.addEventListener('aparte-send', this._onSend);
        this._watchTranscript();
    }

    /**
     * The transcript of the chat the click goes to: the chat around the composer, else
     * the one around this element, else the one `target` names (here, or on that
     * composer). No last resort on the page, unlike the composer's: following another
     * chat's transcript would be worse than following none, which falls back to the send.
     */
    private _resolveTranscript(): Element | null {
        const id = this.getAttribute('target') ?? this._composer?.getAttribute('target') ?? null;
        const chat = chatBoundaryOf(this._composer) ?? chatBoundaryOf(this) ?? (id ? document.getElementById(id) : null);
        if (!chat) return null;
        return chat.matches('aparte-chat-viewport') ? chat : chat.querySelector('aparte-chat-viewport');
    }

    /** Follow the transcript while `empty-only` or `answers` is set, and stop following it when neither is. */
    private _watchTranscript(): void {
        const follows = this.hasAttribute('empty-only') || this.hasAttribute('answers');
        const transcript = follows ? this._resolveTranscript() : null;
        if (transcript !== this._transcript) {
            this._transcriptObserver?.disconnect();
            this._transcriptObserver = null;
            this._transcript = transcript;
            if (transcript) {
                // Bubbles land anywhere under the viewport; `loading` is the other way of
                // not being empty. The same watch `<aparte-chat>` runs for `data-empty`.
                this._transcriptObserver = new MutationObserver(this._onTranscript);
                this._transcriptObserver.observe(transcript, {
                    childList: true, subtree: true, attributes: true, attributeFilter: ['loading'],
                });
            }
        }
        this._onTranscript();
    }

    private _onTranscript = (): void => {
        if (this.hasAttribute('empty-only')) this._applyEmptyOnly();
        if (this.hasAttribute('answers')) this._applyAnswers();
    };

    /**
     * `answers`: the replies the LAST message offered, written by a ```suggestions block
     * (`setupSuggestionBlocks`) as a hidden `[data-aparte-suggestions]` mark in that
     * message. A last message that is the person's, or that offers none, shows none: the
     * offer was for the answer it came with.
     */
    private _applyAnswers(): void {
        // The last message, past the notices after it: "Marie joined" answers nothing, so
        // the replies the answer before it offered still stand.
        const bubbles = this._transcript?.querySelectorAll('aparte-chat-bubble:not([data-kind="notice"])');
        const last = bubbles && bubbles.length ? bubbles[bubbles.length - 1]! : null;
        const marks = last && last.getAttribute('data-role') !== 'user' ? last.querySelectorAll('[data-aparte-suggestions]') : null;
        const mark = marks && marks.length ? marks[marks.length - 1]! : null;
        // The replies of an answer are model text: each sends what its chip shows (`visibleReply`),
        // whatever the mark holds.
        const offered = mark ? parseSuggestions(mark.getAttribute('data-aparte-suggestions') ?? '[]') : [];
        this._showAnswers(offered.map(visibleReply).filter((r): r is string => r !== null));
    }

    /** Show these replies; the same ones already shown redraw nothing (a transcript mutation is frequent). */
    private _showAnswers(list: AparteSuggestion[]): void {
        if (JSON.stringify(list) === JSON.stringify(this._suggestions)) return;
        this._suggestions = list;
        if (this.isConnected) this._render();
    }

    /** Set `hidden`, or lift it only when this element set it: a `hidden` the page wrote stays. */
    private _setHidden(hide: boolean): void {
        if (hide) {
            if (this.hidden) return;
            this.hidden = true;
            this._hidOwn = true;
        } else if (this._hidOwn) {
            this.hidden = false;
            this._hidOwn = false;
        }
    }

    /** One place per starter, and what the chat's kit draws in it. */
    private _chips: { box: HTMLElement; button: RoleHandle<'button'> }[] = [];

    /**
     * Drawn again on every assignment, and a wrapper assigns on every render of the app around
     * it: the chips stay where they are and are told their new words. The focus stays on one,
     * the row where it was scrolled, and what a kit mounted alive.
     */
    private _render(): void {
        const list = this._suggestions;
        this.toggleAttribute('data-empty', list.length === 0);
        let row = this._chips[0]?.box.parentElement;
        const kept = row?.parentElement === this;
        for (const { box, button } of this._chips.splice(kept ? list.length : 0)) { button.destroy(); box.remove(); }
        // A copy of the element carries a row with nobody behind it, and a page may have emptied this one.
        if (!kept || list.length === 0) { this.replaceChildren(); row = null; }
        if (list.length === 0) return;
        if (!row) {
            row = document.createElement('div');
            row.className = 'aparte-suggestions';
            row.setAttribute('role', 'group');
            this.append(row);
        }
        row.setAttribute('aria-label', this._groupLabel());
        list.forEach((suggestion, i) => {
            const [label, prompt] = [labelOf(suggestion), promptOf(suggestion)];
            const ask = { label, shape: 'round', onAct: () => this._activate(suggestion) } as const;
            const box = this._chips[i]?.box ?? buttonBox('aparte-suggestion');
            // The full prompt on hover when the chip shows a shorter label for it.
            if (prompt !== label) box.title = prompt; else box.removeAttribute('title');
            if (this._chips[i]) { this._chips[i].button.update(ask); return; }
            row.append(box);
            this._chips.push({ box, button: mountButton(box, ask, { owner: this }) });
        });
    }

    private _sending = false;
    private _sendingTimer: ReturnType<typeof setTimeout> | undefined;
    private _stopHolding = (): void => {
        this._sending = false;
        clearTimeout(this._sendingTimer);
        window.removeEventListener('aparte-message-start', this._onTurnStart);
    };
    /**
     * The latch ends when ITS chat's turn starts. Another chat's `aparte-message-start` crosses the
     * window too, and must not release it: the second chip would then send a second message while the
     * first is still being built. The composer's own rule: an event naming no chat is for every chat.
     */
    private _onTurnStart = (e: Event): void => {
        const from = (e as CustomEvent).detail?.targetId as string | undefined;
        const own = this._ownChatId();
        if (!from || !own || from === own) this._stopHolding();
    };

    /** The chat the sending composer belongs to: its `target`, else the id of the chat host above it. */
    private _ownChatId(): string | undefined {
        return chatIdOf(this._composer);
    }

    /** A chip sent: no other chip sends until the turn has started, or a second has passed without one. */
    private _holdUntilStreaming(): void {
        this._stopHolding();
        this._sending = true;
        window.addEventListener('aparte-message-start', this._onTurnStart);
        this._sendingTimer = setTimeout(this._stopHolding, 1000);
    }

    private _activate(suggestion: AparteSuggestion): void {
        const detail: AparteSuggestionEventDetail = { label: labelOf(suggestion), prompt: promptOf(suggestion) };
        const proceed = dispatchChatEvent(this, 'aparte-suggestion', detail, { cancelable: true });
        if (!proceed) return;
        // Resolved again at click time: on a page that builds its composer after this
        // element, the one found at connection may have been nothing.
        const composer = this._composer ?? this._resolveComposer();
        if (!composer) {
            console.warn('[aparte-suggestions] no <aparte-composer> to send through — put the element inside one, or point `target` at the chat it serves.');
            return;
        }
        if (composer !== this._composer) this._watchComposer();
        // While a question holds the composer, `submit()` answers it with whatever is selected —
        // a chip the model wrote beside it would send the preselected option as the person's own
        // answer. While a reply streams, `submit()` stops it. Neither is what a chip means.
        const held = composer as AparteComposer & { panelActive?: boolean; streaming?: boolean };
        if (held.panelActive) return;
        const fill = this.getAttribute('mode') === 'fill';
        // The composer only knows it is streaming once the client has built the request and
        // announced it, a few awaits after `aparte-send`: until then a second chip would send a
        // second message, and the client would abandon the first turn for it.
        if (!fill && (held.streaming || this._sending)) return;
        const chipHadFocus = this.contains(document.activeElement);
        // What the person was writing and what they attached are theirs: a chip sends its own
        // text alone, and both are back once it has gone.
        const draft = typeof composer.value === 'string' ? composer.value : '';
        const files = fill ? [] : (composer.attachments ?? []).slice();
        if (files.length) composer.clearAttachments();
        composer.setValue(detail.prompt);
        if (fill) composer.focus();
        else {
            let sent = false;
            const sawSend = (): void => { sent = true; };
            composer.addEventListener('aparte-send', sawSend, { once: true });
            composer.submit();
            composer.removeEventListener('aparte-send', sawSend);
            if (sent) this._holdUntilStreaming();
            if (files.length) composer.addAttachments(files);
            // The person's draft comes back — also when a gate said no (disabled, no model chosen, a
            // blank prompt) and the chip's text was only staged: it must not wait in the field
            // to go out on the next Enter.
            if ((typeof composer.value === 'string' ? composer.value : '') !== draft) composer.setValue(draft);
            // The chip that sent may go with its row (`empty-only`), and the focus with it,
            // to <body>. The person's next move is the composer, so it goes there.
            if (chipHadFocus) composer.focus();
        }
    }
}

/** Define `<aparte-suggestions>`, unless another copy of core already has. */
export function defineSuggestions(): void {
    deferHydrationOf(AparteSuggestions);
    if (!customElements.get('aparte-suggestions')) customElements.define('aparte-suggestions', AparteSuggestions);
}
