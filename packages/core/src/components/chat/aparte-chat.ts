import type { AparteChatViewport } from '../viewport/aparte-chat-viewport.js';
import type { AparteComposer } from '../composer/aparte-composer.js';
// Defines <aparte-elicitation>, which the default composition below writes. A tag
// nothing has defined is an inert unknown element, so the import is the difference
// between a presenter and a placeholder.
import { escapeAttr } from '../../utils/escape.js';
import { isTranscriptEmpty } from '../../utils/transcript.js';
import { gateGlide } from './glide-gate.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';

/** How the messages of a chat stand. See `message-layout` on `<aparte-chat>`. */
export type AparteMessageLayout = 'reply' | 'bubbles' | 'log';

/**
 * AparteChat - The Shell
 *
 * The container element for a chat. It lays out its Light DOM children as a flex
 * column: an `<aparte-chat-viewport>` takes the space left over (`flex: 1 1 auto`)
 * and scrolls, an `<aparte-composer>` keeps its own height below it. Light DOM on
 * purpose, so the page's own global CSS reaches inside.
 *
 * The presence of an `<aparte-chat-viewport>` child at connect is the exact test for
 * "the author composed this". Find one and the children are used as given — this
 * element moves none of them, so anything else you drop in (a header, a banner above
 * the composer) is simply another row of that column, in DOM order. Find none and
 * `innerHTML` is OVERWRITTEN with a default composition — a viewport, an
 * `<aparte-elicitation>` presenter, and a composer shell holding an input and a send
 * button, plus the two attachment primitives when `attachments` is set — so children
 * written without a viewport anywhere inside them are destroyed, that header included. One is
 * kept: `slot="empty-state"`, your welcome, which stands over the composer while the chat is empty.
 * The test is a DESCENDANT query, so a viewport nested in a wrapper of your own still
 * counts — compose it yourself with the viewport somewhere in the tree, or leave the tag
 * empty. Angular's wrapper sets `framework-managed` instead of relying on that test,
 * because its children do not exist yet when this element upgrades; React, Vue and
 * Svelte never create this element at all, so the question does not arise for them.
 *
 * Being a component (not a bare `<div>`), it also owns behaviour a wrapper div
 * can't: it watches its own viewport and says whether the conversation is empty —
 * `data-empty`, in the attribute list below, is that watcher's output — and with
 * `center-empty` the stylesheet keeps the composer centered as a welcome state until
 * the first `<aparte-chat-bubble>` lands, then slides to the normal layout, with no
 * external JavaScript. The watcher needs a viewport somewhere inside: hand-written
 * markup always has one, because composing the default injects it, and Angular's
 * `framework-managed` host gets its watcher once the template has rendered the
 * viewport. The stylesheet centers through
 * `aparte-chat[center-empty][data-empty]` and its DIRECT viewport child, so a
 * framework-managed host that nests the viewport inside a container of its own gets
 * nothing from the attribute — the wrappers ship their own centered layout.
 *
 * It is also one of the anchors where core re-declares its derived CSS layer, so
 * overriding a master — `--aparte-primary`, a surface, a text colour — on a single
 * `<aparte-chat>` re-derives the values computed from it for that instance rather
 * than moving one button. That is per-instance theming. The literal palette is
 * deliberately not re-declared here, so a chat nested in a dark wrapper stays dark.
 *
 * Presentational only: it does NOT wire a transport/client. Attach an
 * `AparteClient`, or handle `aparte-send` yourself, as with the primitives.
 * Size the element via CSS (a height, or let it fill a sized parent).
 *
 * Every event listed below reaches a listener on this element: the composer's, the
 * transcript's and each message's bubble up from the parts, and the turn's lifecycle comes
 * from the host that drives the chat (an `AparteClient`, or the framework host a wrapper
 * runs). The page-wide ones go out on `window` instead — `aparte-abort`, `aparte-compact`,
 * `aparte-config-change` — and a listener here never hears them.
 *
 * Composing it yourself is the other form, and the container still lays it out and still
 * runs `center-empty`. It is written out here rather than as a second `@example` for a
 * mechanical reason: every element-own example is concatenated into ONE live frame on the
 * generated reference page, so a second `<aparte-chat>` there rendered as a second whole
 * chat — two empty composers with 600px of nothing between them.
 *
 * ```html
 * <aparte-chat center-empty attachments style="height: 24rem">
 *   <aparte-chat-viewport></aparte-chat-viewport>
 *   <aparte-composer>
 *     <div class="aparte-composer-shell">
 *       <div class="aparte-composer-row">
 *         <aparte-composer-input></aparte-composer-input>
 *         <aparte-composer-send></aparte-composer-send>
 *       </div>
 *     </div>
 *   </aparte-composer>
 * </aparte-chat>
 * ```
 *
 * @element aparte-chat
 * @attr {boolean} data-aparte-chat - Reflected BY the element once it is connected: the marker the
 *   React, Vue and Svelte wrappers put on the `<div>` they render in its place, and Angular's
 *   component on its host. `[data-aparte-chat]` finds the chat whatever the framework, which is
 *   the root a test starts from. Every rule core ships for `[data-aparte-chat]` names
 *   `aparte-chat` too, so the attribute restyles nothing. Read-only.
 * @attr {string} placeholder - Placeholder for the composer input (default composition)
 * @attr {boolean} disabled - Disables the composer
 * @attr {boolean} submit-on-enter - Forwarded to the composer by value: `submit-on-enter="false"`
 *   makes Enter break the line and Shift+Enter send (the bare attribute, or none, keeps the
 *   default — Enter sends). The four wrappers expose the same switch as `submitOnEnter`.
 * @attr {'chat'|'page'|'off'} type-to-focus - Forwarded to the composer: a key typed while no
 *   field has the caret returns to the input. `chat` (the default): only after a click or a
 *   selection in the chat. `page`: from anywhere in the page. `off`: never. The four wrappers
 *   expose it as `typeToFocus`.
 * @attr {'off'} edit-last-key - Forwarded to the composer: `off` turns off ↑ in an empty field,
 *   which otherwise opens the person's last message for editing wherever the `edit` bubble action
 *   is on. The four wrappers expose it as `editLastKey`.
 * @attr {string} stop-key - Forwarded to the composer: a key that stops the reply being written
 *   while the focus is in the composer, as Stop does (`stop-key="Escape"`). None by default. The
 *   four wrappers expose it as `stopKey`.
 * @attr {boolean} center-empty - Center the composer as a welcome state until the first message, then slide to the normal layout
 * @attr {boolean} data-empty - Reflected BY the element while its viewport holds no
 *   `<aparte-chat-bubble>` and is not `loading` — set again when the conversation is cleared.
 *   With or without `center-empty`: the stylesheet centers the composer through
 *   `aparte-chat[center-empty][data-empty]`, and an app styles or scripts its own empty state
 *   against `aparte-chat[data-empty]`. Read-only.
 * @attr {boolean} data-glide - Reflected BY the element at the first key or pointer in the page, or
 *   the first send: from then on `center-empty` slides the composer between the welcome and the
 *   conversation. Before it, a conversation a script restores on load lands in one frame. Read-only.
 * @attr {boolean} overlay-composer - The ChatGPT anatomy, opt-in: the transcript's scroll
 *   surface spans the whole column and the composer (with the rest of the bottom stack)
 *   floats over it, so the scrollbar runs edge to edge instead of stopping at the
 *   composer's top. The viewport measures the stack and publishes
 *   `--aparte-bottom-inset`; content, spacer and the scroll button clear it. Followed by
 *   the viewport: it can be set or removed after the chat mounts. Also honoured on a
 *   wrapper's `[data-aparte-chat]` root.
 * @attr {string} composer-layout - The order of the parts of the message box: `inline`, one line,
 *   Attach, the text, then Send; `stacked`, the text over a row that starts with Attach and ends with
 *   Send; `under`, one line with the toolbar under the box; `dock`, as `stacked`, from side to side of
 *   the chat with no frame, the way an editor's panel has it. Can be changed after the chat mounts:
 *   what is typed, the files and the focus stay. The default is `inline`, and `stacked` in a wrapper
 *   given a `toolbar` (`composerLayout` there). A composer you write yourself is laid out by its own
 *   markup.
 * @attr {string} message-layout - How the messages stand: `reply`, the default, the person's at the end
 *   of the column and the reply across it; `bubbles`, a bubble on each side; `log`, who spoke and when
 *   in a margin, the words of both in one column (one over the other under 640px). The colours stay
 *   the theme's. Can be changed at any time. The four wrappers expose it as `messageLayout`.
 * @attr {boolean} framework-managed - The wrapper's explicit hands-off signal: set it and this
 *   element composes none of its own children, because the framework owns them. Read once at
 *   connect (it is not observed), so it has to be in the initial markup. Angular's wrapper sets
 *   it on this element — its component selector IS `aparte-chat`; React/Vue/Svelte render a
 *   `[data-aparte-chat]` div and never create this element at all.
 * @attr {boolean} attachments - Add the file picker + chips strip to the default composition (opt-in: the host must consume the files — an `AparteClient` does, a hand-rolled loop must read `event.detail.files`)
 *
 * @fires {CustomEvent<AparteSendEventDetail>} aparte-before-send - A message is about to be sent from
 *   the composer, with the detail `aparte-send` will carry. Cancelable: `preventDefault()` holds it,
 *   the text and the files stay in the composer and nothing reaches the thread; call the composer's
 *   `submit()` to send it once it can go (an engine loaded, a confirmation given).
 * @fires {CustomEvent<AparteSendEventDetail>} aparte-send - A message was sent from the composer: its
 *   text, its attachments and the chat it is for. An `AparteClient` answers it; with none, your loop
 *   starts here. In a framework wrapper's chat the message is already in the thread when this fires:
 *   do not append it again.
 * @fires {CustomEvent} aparte-cancel - Stop was pressed in the composer. No detail; the turn it stops
 *   ends with `aparte-message-aborted`.
 * @fires {CustomEvent<AparteComposerChangeEventDetail>} aparte-composer-change - The composer's state
 *   changed — its value, streaming, disabled, attachments or panel — folded into one event that carries
 *   all of it.
 * @fires {CustomEvent<AparteActionClickEventDetail>} aparte-action-click - A button your app placed in
 *   the composer (`<aparte-composer-action>`) was clicked; `detail.actionId` says which.
 * @fires {CustomEvent<AparteAttachmentPreviewEventDetail>} aparte-attachment-preview - An attachment
 *   was clicked — in a message, or in the composer's strip before sending — asking the app to open it.
 *   Sent only once `setHostHandlers` declared `attachmentPreview` (or `filePreview`, for a sent file).
 * @fires {CustomEvent<AparteMessageStartEventDetail>} aparte-message-start - A reply began, before its
 *   first token.
 * @fires {CustomEvent<AparteSegmentUpdateEventDetail>} aparte-segment-update - A segment of the reply
 *   grew or settled while it streamed.
 * @fires {CustomEvent<AparteMessageDoneEventDetail>} aparte-message-done - The reply finished: its token
 *   usage, and why the model stopped when the provider said (`finishReason: 'length'` is a reply cut off).
 * @fires {CustomEvent<AparteMessageErrorEventDetail>} aparte-message-error - The turn failed;
 *   `detail.error` is the failure, with its `code`. The event to bind to show it.
 * @fires {CustomEvent<AparteMessageAbortedEventDetail>} aparte-message-aborted - The turn ended early:
 *   Stop was pressed, or `abort()` was called.
 * @fires {CustomEvent<AparteMessagePausedEventDetail>} aparte-message-paused - A server loop paused the
 *   turn on calls only the page can answer — an approval, a browser tool. Not the end: the reply is worth
 *   saving now, and `aparte-message-resumed` follows the answer.
 * @fires {CustomEvent<AparteMessageResumedEventDetail>} aparte-message-resumed - A paused turn goes on,
 *   into the same reply, once the page answered its calls.
 * @fires {CustomEvent<AparteTranscriptChangeEventDetail>} aparte-transcript-change - The app wrote into
 *   the transcript outside a turn (an advisor's reply, a notice, a note). A conversation controller saves on it.
 * @fires {CustomEvent<AparteToolApprovalRequestDetail>} aparte-tool-approval-request - A tool marked
 *   `needsApproval` is about to run and waits for a decision. Core's own gate asks in the composer;
 *   listen to present the decision yourself.
 * @fires {CustomEvent<AparteConversationLoadedDetail>} aparte-conversation-loaded - A conversation's
 *   messages are on screen, after a load that succeeded and that nobody left meanwhile: the moment to
 *   scroll or to measure.
 * @fires {CustomEvent<ApartePathChangedEventDetail>} aparte-path-changed - The active branch changed —
 *   after a retry, an edit or a move in the `‹1/2›` picker — carrying the messages now on the path.
 * @fires {CustomEvent} aparte-reset-done - The transcript was emptied (`clearAll()` finished). No detail.
 * @fires {CustomEvent<AparteActionEventDetail>} aparte-action - A custom button of a message's action
 *   bar, one `registerAction()` placed there, was pressed; `detail.actionId` says which.
 * @fires {CustomEvent<AparteRetryEventDetail>} aparte-retry - Retry was pressed on a reply; the host
 *   forks the turn.
 * @fires {CustomEvent<AparteContinueEventDetail>} aparte-continue - Continue was pressed under a reply
 *   cut off; the host carries it on in place.
 * @fires {CustomEvent<AparteEditEventDetail>} aparte-edit - An edit of a message was saved; the host
 *   answers it again from there.
 * @fires {CustomEvent<AparteFeedbackEventDetail>} aparte-feedback - Thumbs up or down on a reply.
 * @fires {CustomEvent<AparteFeedbackReasonEventDetail>} aparte-feedback-reason - The reason picked
 *   after a thumbs-down.
 * @fires {CustomEvent<AparteMessageInfoEventDetail>} aparte-message-info - The info button of a reply
 *   was pressed; `detail.usage` carries its token usage when known.
 * @fires {CustomEvent<AparteLinkClickEventDetail>} aparte-link-click - A link the model wrote is about
 *   to be followed. Cancelable: `preventDefault()` keeps the browser from navigating, so the app can
 *   route the link itself.
 *
 * @cssprop [--aparte-chat-bottom-gap=var(--aparte-space-8)] - Space below the
 *   composer, as `padding-block-end` on the shell (the same rule covers a wrapper's
 *   `[data-aparte-chat]` root). The gap belongs to this element because padding applied
 *   from outside would also shrink the scroll area, stopping the transcript short of the
 *   edge instead of scrolling to it.
 *
 * @example
 * <!-- Left empty it fills in a viewport, an input and a send button. -->
 * <aparte-chat center-empty placeholder="Say something…" style="height: 24rem"></aparte-chat>
 *
 * <script>
 *   // Seeded so the frame shows a real exchange rather than an empty box: this
 *   // example is RENDERED, not only read.
 *   const chat = document.querySelector('aparte-chat');
 *   chat.viewport.appendMessage({ id: 'u1', role: 'user', content: 'What is a transport?' });
 *   chat.viewport.appendMessage({
 *     id: 'a1',
 *     role: 'assistant',
 *     content: 'The object that talks to the model. Swap it and the UI does not change.',
 *   });
 * </script>
 */
export class AparteChat extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['placeholder', 'disabled', 'submit-on-enter', 'attachments', 'composer-layout', 'type-to-focus', 'stop-key', 'edit-last-key'];
  }

  private _observer: MutationObserver | null = null;
  private _loadingObserver: MutationObserver | null = null;
  private _offGlide: (() => void) | null = null;
  /** Waits for a `<aparte-chat-viewport>` child to appear — see `_watchForViewport`. */
  private _childObserver: MutationObserver | null = null;
  /** The viewport is loading and the gate is on — see `_applyLoadingGate`. */
  private _gated = false;
  /** The composer's `disabled` is the gate's to remove, not one the consumer set. */
  private _gateOwns = false;

  /**
   * True only for the composition THIS element injected. An author-provided
   * composer (or a `framework-managed` host) is never edited by the attachments
   * toggle below — those own their own markup.
   */
  private _ownsShell = false;

  connectedCallback(): void {
    // The marker the framework wrappers' roots carry, so one selector finds the chat in all
    // five. Not observed and never taken off: it says what this element is, not a state.
    this.setAttribute('data-aparte-chat', '');
    this._render();
    this._forwardAttr('placeholder');
    this._forwardAttr('disabled');
    this._forwardAttr('submit-on-enter');
    this._forwardAttr('type-to-focus');
    this._forwardAttr('stop-key');
    this._forwardAttr('edit-last-key');
    this._syncEmptyWatch();
    this._syncLoadingWatch();
    this._watchForViewport();
    this._offGlide?.();
    this._offGlide = gateGlide(this);
  }

  disconnectedCallback(): void {
    this._offGlide?.();
    this._offGlide = null;
    this._observer?.disconnect();
    this._observer = null;
    this._loadingObserver?.disconnect();
    this._loadingObserver = null;
    this._childObserver?.disconnect();
    this._childObserver = null;
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;
    if (name === 'attachments') {
      this._syncAttachments();
      return;
    }
    if (name === 'composer-layout') {
      this._syncLayout();
      return;
    }
    // Where a typed key goes, and which key stops a reply, say nothing about the files already
    // picked: mirrored as is, without the attachment reset the forwards below end with.
    if (name === 'type-to-focus' || name === 'stop-key' || name === 'edit-last-key') {
      const composer = this.querySelector('aparte-composer');
      if (newValue !== null) composer?.setAttribute(name, newValue);
      else composer?.removeAttribute(name);
      return;
    }
    // placeholder / disabled forward to the inner composer. An explicit removal
    // mirrors through; a never-set attribute is left alone (so a caller-provided
    // composer keeps its own). While the transcript is on its way the composer stays
    // disabled whatever the consumer does to the attribute — the gate lifts with the wait.
    if (name === 'disabled' && newValue === null && this._gated) {
      this._gateOwns = true;
      return;
    }
    const composer = this.querySelector('aparte-composer');
    if (!composer) return;
    if (newValue !== null) composer.setAttribute(name, newValue);
    else composer.removeAttribute(name);
  }

  /** The message viewport (yours or the default), or `null` before connect. */
  get viewport(): AparteChatViewport | null {
    return this.querySelector('aparte-chat-viewport');
  }

  /** The composer (yours or the default), or `null` before connect. */
  get composer(): AparteComposer | null {
    return this.querySelector('aparte-composer');
  }

  private _render(): void {
    // A framework wrapper renders the composition itself — and its children do not
    // exist yet when this runs (the element is upgraded on insert, before the
    // framework's template renders), so the viewport check below can't see them.
    // `framework-managed` is the wrapper's explicit "hands off" signal: without it
    // the default composition below would be injected UNDER the framework's own.
    if (this.hasAttribute('framework-managed')) return;

    // Author-provided composition wins — if a viewport is already inside, use the
    // children as given and only lay them out (via CSS). Otherwise fill in a
    // default viewport + composer so the empty tag "just works".
    if (this.querySelector('aparte-chat-viewport')) return;

    // The composer's `placeholder` is read by its input via `closest()` at upgrade
    // time (no event), so it must be on the element in the initial markup.
    const placeholder = this.getAttribute('placeholder');
    const composerAttrs =
      (placeholder !== null ? ` placeholder="${escapeAttr(placeholder)}"` : '') +
      (this.hasAttribute('disabled') ? ' disabled' : '');

    // Attachments are opt-in: the picker only makes sense when the host consumes
    // the files (an `AparteClient` inlines them per `rawFileInject`; a hand-rolled
    // loop must read `event.detail.files`). Offering it unconditionally would show
    // a button that silently drops what the user attached.
    const attachments = this.hasAttribute('attachments');
    const field = '<aparte-composer-input></aparte-composer-input>';
    const stacked = this._isStacked();

    /*
     * The presenter ships in the default composition.
     *
     * It renders nothing by itself — it registers as the presenter for this subtree and
     * mounts a panel in the composer when something asks. The BUILT-IN approval gate
     * asks through it, so a chat without one cannot honour `needsApproval` at all.
     * An affordance core can honour end to end is on by default; leaving this out would
     * make the gate depend on a tag nobody was told to write.
     */
    // The app's welcome is kept, over the message box: the sheet shows it while the chat is empty.
    const welcome = this.querySelector(':scope > [slot="empty-state"]');
    this.innerHTML = `
      <aparte-chat-viewport></aparte-chat-viewport>
      <aparte-elicitation></aparte-elicitation>
      <aparte-composer${composerAttrs}>
        <div class="aparte-composer-shell">
          ${attachments ? '<aparte-composer-attachments></aparte-composer-attachments>' : ''}
          ${stacked ? field : ''}
          <div class="aparte-composer-row">
            ${attachments ? '<aparte-composer-add-attachment></aparte-composer-add-attachment>' : ''}
            ${stacked ? '' : field}
            <aparte-composer-send></aparte-composer-send>
          </div>
        </div>
      </aparte-composer>
    `;
    if (welcome) this.firstElementChild!.after(welcome);
    this._ownsShell = true;
  }

  private _isStacked(): boolean {
    return ['stacked', 'dock'].includes(this.getAttribute('composer-layout')!);
  }

  /**
   * Move the field where the layout has it, in the composition we injected. The same element: it
   * keeps its text, and takes the focus back (`aparte-composer-input`'s `_takeOver`).
   */
  private _syncLayout(): void {
    if (!this._ownsShell) return;
    const field = this.composer?.querySelector('aparte-composer-input');
    const row = this.composer?.querySelector('.aparte-composer-row');
    if (!field || !row) return;
    if (this._isStacked()) row.before(field);
    else if (field.parentElement !== row) {
      const picker = row.querySelector(':scope > aparte-composer-add-attachment');
      if (picker) picker.after(field);
      else row.prepend(field);
    }
  }

  /**
   * Add/remove the two attachment primitives on the composition we injected, so
   * toggling the attribute after mount works like the wrappers' reactive prop
   * (there, a re-render does it). Author-provided markup is left alone.
   */
  private _syncAttachments(): void {
    if (!this._ownsShell) return;
    const composer = this.composer;
    const shell = composer?.querySelector('.aparte-composer-shell');
    const row = shell?.querySelector('.aparte-composer-row');
    if (!composer || !shell || !row) return;

    const strip = shell.querySelector('aparte-composer-attachments');
    const picker = row.querySelector('aparte-composer-add-attachment');

    if (this.hasAttribute('attachments')) {
      if (!strip) shell.prepend(document.createElement('aparte-composer-attachments'));
      if (!picker) row.prepend(document.createElement('aparte-composer-add-attachment'));
      return;
    }

    strip?.remove();
    picker?.remove();
    // Files picked before the capability was withdrawn would otherwise ride on
    // the next send with nothing in the UI showing them.
    composer.clearAttachments();
  }

  /** Set an attribute on the inner composer only when the shell carries it. */
  private _forwardAttr(name: string): void {
    if (!this.hasAttribute(name)) return;
    this.querySelector('aparte-composer')?.setAttribute(name, this.getAttribute(name) ?? '');
  }

  /**
   * Watch the viewport so `data-empty` follows the conversation.
   *
   * Runs whether or not `center-empty` is set, so an app that wants starters on an
   * empty thread, or a welcome of its own, can read `data-empty` instead of counting
   * messages itself. Every selector core writes against it requires `[center-empty]`,
   * so reflecting it everywhere moves no layout.
   */
  private _syncEmptyWatch(): void {
    this._observer?.disconnect();
    this._observer = null;

    const viewport = this.querySelector('aparte-chat-viewport');
    if (!viewport) return;

    this._updateEmpty();
    // A message is an <aparte-chat-bubble>; watch the viewport for the first one — and
    // for its `loading` attribute, the other way of not being empty.
    this._observer = new MutationObserver(() => this._updateEmpty());
    this._observer.observe(viewport, { childList: true, subtree: true, attributes: true, attributeFilter: ['loading'] });
  }

  /**
   * A transcript on its way cannot take a message: while the viewport says `loading`
   * the composer is disabled, whatever else the chat is set to. A send in that window
   * raced the fetch — the controller appended to a history that `setMessages`
   * overwrote a moment later. Independent of `center-empty`: every chat gates.
   */
  private _syncLoadingWatch(): void {
    this._loadingObserver?.disconnect();
    this._loadingObserver = null;
    const viewport = this.querySelector('aparte-chat-viewport');
    if (!viewport) return;
    this._applyLoadingGate();
    this._loadingObserver = new MutationObserver(() => this._applyLoadingGate());
    this._loadingObserver.observe(viewport, { attributes: true, attributeFilter: ['loading'] });
  }

  /**
   * Both watches above need a viewport to observe, and there might not be one at
   * connect: `<aparte-chat framework-managed>` IS Angular's host element — upgraded on
   * insert, filled by the template afterwards — and hand-written markup upgrades before
   * its children are parsed. This waits for the child to arrive, installs them, and
   * stops, so every chat gates, including those whose transcript is fetched.
   */
  private _watchForViewport(): void {
    this._childObserver?.disconnect();
    this._childObserver = null;
    if (this.querySelector('aparte-chat-viewport')) return;
    this._childObserver = new MutationObserver(() => {
      if (!this.querySelector('aparte-chat-viewport')) return;
      this._childObserver?.disconnect();
      this._childObserver = null;
      this._syncEmptyWatch();
      this._syncLoadingWatch();
    });
    this._childObserver.observe(this, { childList: true, subtree: true });
  }

  /**
   * The gate only ever ADDS `disabled` and only ever removes what it added: a `disabled`
   * the consumer set — on this element, or on a composer of their own — stays.
   */
  private _applyLoadingGate(): void {
    const composer = this.querySelector('aparte-composer');
    const loading = this.querySelector('aparte-chat-viewport')?.hasAttribute('loading') ?? false;
    if (!composer) return;
    if (loading && !this._gated) {
      this._gated = true;
      // Already disabled: nothing to add, and nothing to take back later — unless the
      // consumer lifts theirs during the wait, which makes the attribute the gate's.
      this._gateOwns = !composer.hasAttribute('disabled');
      composer.setAttribute('disabled', '');
    } else if (!loading && this._gated) {
      this._gated = false;
      if (this._gateOwns && !this.hasAttribute('disabled')) composer.removeAttribute('disabled');
      this._gateOwns = false;
    }
  }

  /**
   * Empty means no message AND none on its way. A viewport that says `loading` holds
   * no bubble yet but does not count as empty, so the welcome and the centred composer
   * stay hidden while a conversation is being fetched.
   */
  private _updateEmpty(): void {
    const viewport = this.querySelector('aparte-chat-viewport');
    this.toggleAttribute('data-empty', !viewport || isTranscriptEmpty(viewport));
  }

}

// Register the custom element
/** Define `<aparte-chat>`, unless another copy of core already has. */
export function defineChat(): void {
    deferHydrationOf(AparteChat);
    if (!customElements.get('aparte-chat')) customElements.define('aparte-chat', AparteChat);
}
