import {
    AfterViewInit,
    Component,
    CUSTOM_ELEMENTS_SCHEMA,
    ElementRef,
    Injector,
    NgZone,
    OnDestroy,
    PLATFORM_ID,
    ViewChild,
    QueryList,
    ViewChildren,
    afterNextRender,
    contentChild,
    input,
    linkedSignal,
    output,
    signal,
    computed,
    untracked,
    ChangeDetectionStrategy,
    TemplateRef,
    inject,
    effect,
    booleanAttribute,
    numberAttribute,
} from '@angular/core';
import { NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { Observable } from 'rxjs';
import type {
    AparteMessage,
    AparteSegment,
    AparteChatHostBinding,
    AparteConfig,
    AparteChatImperativeApi,
    AparteChatSession,
    AparteComposer,
    AparteComposerLayout,
    AparteMessageLayout,
    AparteTypeToFocus,
} from '@aparte/core';
import { AparteChatHost, aparteGlobalConfig, authorTypeOf, isAwaitingReply, releaseDeferredHydration, uuid } from '@aparte/core';
import { AparteBubbleDirective } from './aparte-bubble.directive';
import { leaveOutlet } from './outlet';
import { AparteChatEvents } from '../generated/chat-events';

/**
 * A default-ON input: unset (`undefined`, `null`) keeps it ON, as React, Vue and Svelte do.
 * `booleanAttribute(undefined)` is `false`, so a binding to a field that is not always set
 * (`[elicitation]="opts.elicitation"`) turned the default off: no presenter, and every call
 * needing approval aborted with nothing on screen to click.
 */
function onUnlessFalse(value: unknown): boolean {
    return value === undefined || value === null ? true : booleanAttribute(value);
}

/**
 * AparteChatComponent — the Angular wrapper (21 and 22, zone or zoneless)
 *
 * Standalone component wrapping aparté Web Components with Angular Signals.
 * The streaming / branch-navigation / host-method orchestration (orphan-stream
 * guard, lifecycle tracking, conversation lifecycle, bubble reconciliation)
 * lives in the framework-agnostic `AparteChatHost` from `@aparte/core`; this
 * component only owns the Angular-idiomatic surface (signals, template, DI) and
 * binds the host over its `messages` signal.
 */
@Component({
    selector: 'aparte-chat',
    standalone: true,
    imports: [NgTemplateOutlet],
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    changeDetection: ChangeDetectionStrategy.OnPush,
    // This selector is ALSO core's `<aparte-chat>` custom element, so the host gets
    // upgraded by core on insert. `framework-managed` tells that shell to keep its
    // hands off: THIS component renders the viewport + composer and drives them
    // through AparteChatHost. Without it, core injects its default composition
    // underneath ours (its own check can't see our children — they render later).
    // `defer-hydration` until the host is built, in the server render and while the browser
    // hydrates it: core's elements — this host among them — leave the server's DOM alone.
    // `data-aparte-chat` is the marker React, Vue and Svelte put on the root they render, so
    // `[data-aparte-chat]` finds the chat in all five. Core writes it on connect too, but a
    // server render never connects the element: declared here, the HTML the server sends has it.
    host: { 'framework-managed': '', 'data-aparte-chat': '', '[attr.defer-hydration]': "hydrating() ? '' : null" },
    template: `
    <div
      class="aparte-chat-container"
      [class]="containerClass()"
      [style]="containerStyle()"
      [class.aparte-chat-container--auto-center]="centerWhenEmpty()"
      [attr.overlay-composer]="overlayComposer() ? '' : null"
      [attr.composer-layout]="composerLayout()"
      [attr.message-layout]="messageLayout() ?? null"
      [attr.data-aparte-empty]="centerWhenEmpty() && messages().length === 0 && !waiting() ? '' : null"
    >
      <aparte-chat-viewport #viewport framework-managed="" [attr.loading]="waiting() ? '' : null">
        @if (waiting()) {
          <!-- The wait, drawn here because this DOM is Angular's: the kit's skeleton
               recipe, and a line for a screen reader. -->
          <div class="aparte-viewport-loading" aria-hidden="true">
            <span class="aparte-skeleton aparte-skeleton--rect aparte-viewport-loading__user"></span>
            <span class="aparte-skeleton aparte-skeleton--text"></span>
            <span class="aparte-skeleton aparte-skeleton--text"></span>
            <span class="aparte-skeleton aparte-skeleton--text"></span>
            <span class="aparte-skeleton aparte-skeleton--text aparte-viewport-loading__last"></span>
          </div>
          <span class="aparte-viewport-loading-status aparte-sr-only" role="status">{{ loadingText }}</span>
        }
        @if (messages().length === 0 && !waiting()) {
          <!-- Welcome / placeholder shown inside the viewport while empty. -->
          <ng-content select="[slot='empty-state']"></ng-content>
        }
        @for (message of messages(); track message.id) {
          @if (bubbleTemplate() || bubbleDirective()) {
            <!-- Render your OWN element per message ([bubbleTemplate], else an
                 <ng-template aparteBubble> written as content); driven by the
                 reactive messages() signal so it streams live. -->
            <ng-container
              [ngTemplateOutlet]="bubbleTemplate() ?? bubbleDirective()?.template ?? null"
              [ngTemplateOutletContext]="{ $implicit: message }"
            ></ng-container>
          } @else {
            <aparte-chat-bubble
              #bubble
              [attr.message-id]="message.id"
              [attr.data-role]="message.role"
              [attr.data-kind]="message.kind ?? (message.compaction ? 'compaction' : null)"
              [attr.name]="message.author?.name ?? null"
              [attr.data-author-type]="message.author ? authorType(message) : null"
              [attr.timestamp]="message.timestamp"
              [attr.content]="message.content"
              [attr.streaming]="awaitingReply(message) ? '' : null"
            ></aparte-chat-bubble>
          }
        }
        <aparte-chat-status
          [attr.visible]="isTyping() ? '' : null"
          [attr.text]="typingLabel"
        ></aparte-chat-status>
      </aparte-chat-viewport>

      <!-- The presenter for a request to the human (approval gate, ask_user…).
           Renders nothing until something asks; on by default as in <aparte-chat>. -->
      @if (elicitation()) {
        <aparte-elicitation></aparte-elicitation>
      }

      <div class="aparte-above-composer"><ng-content select="[slot='above-composer']"></ng-content></div>

      <aparte-composer
        #input
        [attr.placeholder]="placeholder()"
        [attr.disabled]="disabled() || waiting() ? '' : null"
        [attr.submit-on-enter]="submitOnEnter() ? null : 'false'"
        [attr.type-to-focus]="typeToFocus() === 'chat' ? null : typeToFocus()"
        [attr.stop-key]="stopKey() || null"
        [attr.edit-last-key]="editLastKey() === 'off' ? 'off' : null"
        (aparte-send)="onAparteSend()"
      >
        <!-- Custom composer via [slot='composer']; falls back to the default
             shell (input · send + footer slots, plus the attachment primitives
             when the attachments input is set). Project your own
             aparte-composer-* layout for a skin-specific composer. -->
        <ng-content select="[slot='composer']">
          <!-- What sits beside Send, or under the box. ONE slot: placement is the DOM order of
               what you project, and margin-inline-start:auto pushes a control to the end (a
               logical property, so it reads correctly in RTL). Content is projected in one place
               only, hence the template, drawn where the layout has it.
               Angular cannot test whether anything projects into an ng-content, so
               unlike the other three wrappers the element is always rendered -- but it
               declares itself data-empty when nothing lands in it, and the stylesheet
               hides it then. The guarantee no longer depends on Angular stripping
               template whitespace. -->
          <ng-template #bar>
            <aparte-composer-toolbar>
              <ng-content select="[slot='toolbar']"></ng-content>
            </aparte-composer-toolbar>
          </ng-template>
          <div class="aparte-composer-shell">
            @if (attachments()) {
              <aparte-composer-attachments></aparte-composer-attachments>
            }
            @if (over()) {
              <aparte-composer-input></aparte-composer-input>
            }
            <div class="aparte-composer-row">
              @if (attachments()) {
                <aparte-composer-add-attachment></aparte-composer-add-attachment>
              }
              @if (!over()) {
                <aparte-composer-input></aparte-composer-input>
              }
              @if (composerLayout() !== 'under') {
                <ng-container [ngTemplateOutlet]="bar"></ng-container>
              }
              <aparte-composer-send></aparte-composer-send>
            </div>
          </div>
          @if (composerLayout() === 'under') {
            <ng-container [ngTemplateOutlet]="bar"></ng-container>
          }
        </ng-content>
      </aparte-composer>
    </div>
  `,
    styles: [`
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }

    .aparte-chat-container {
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      overflow: hidden;
    }

    aparte-chat-viewport {
      flex: 1;
      min-height: 0;
    }

    aparte-composer {
      flex-shrink: 0;
    }
  `]
})
export class AparteChatComponent extends AparteChatEvents implements AfterViewInit, OnDestroy, AparteChatImperativeApi {
    constructor() {
        super();
        leaveOutlet(this.elementRef.nativeElement, this._injector);
        // Reactive effect to reconcile bubbles when the messages signal updates.
        // Debounced with requestAnimationFrame so rapid token bursts only trigger
        // one sync per paint frame instead of N syncs for N tokens.
        effect(() => {
            // Read the signal so the effect tracks it — and react to EVERY value,
            // the empty list included. React, Vue and Svelte all re-sync
            // unconditionally, and emptying the transcript is exactly when the host
            // has to let go of the bubbles that just went away. With the default
            // bubbles `bubbleRefs.changes` hid the divergence; under a custom
            // `[bubbleTemplate]` that query never fires and this was the only path.
            this.messages();
            // A server render has no frame to wait for and no host to sync.
            if (!this._isBrowser || this._syncRafId !== null) return;
            this._syncRafId = requestAnimationFrame(() => {
                this._syncRafId = null;
                this._host?.syncBubbles();
            });
        });

        // A parent that empties [messages] starts a new conversation: the host lets go of
        // its render cache then — the same rule React, Vue and Svelte apply.
        effect(() => {
            const next = this.messagesInput();
            // An echo of the chat's own emptied list is not a parent starting over.
            if (next.length === 0 && !this._emitted.has(next)) untracked(() => this._host?.clearRenderCache());
        });

        // A new [config]: the host moves the chat to it once the turn in flight has ended, and the
        // two locale strings follow the new one's language. Before the host exists, the host is
        // created with whatever this input holds then.
        effect(() => {
            const next = this.config();
            untracked(() => {
                if (!this._host) return;
                this._inTheCheck(() => this._host?.setConfig(next));
                this._unsubscribeLocale?.();
                this._unsubscribeLocale = (next ?? aparteGlobalConfig).subscribe(() => this._localeTick.update((n) => n + 1));
                this._localeTick.update((n) => n + 1);
            });
        });

        // And [session], the same way.
        effect(() => {
            const next = this.session();
            untracked(() => this._inTheCheck(() => this._host?.setSession(next)));
        });

        // [conversationId] drives the host, which takes the first value when it is created. The
        // host opens a new id, unless it is the conversation the chat already shows or is
        // creating: the id handed back from (conversationCreated), or from
        // `ConversationManagerService.activeId`, which names the new conversation before the
        // chat holds it — both arrive while the first reply streams. Asked of the host, not of
        // a copy kept here: an `aparte-conversation-select` or `setConversationId()` moves the
        // chat without this input hearing of it.
        effect(() => {
            const next = this.conversationIdInput() ?? null;
            untracked(() => this._inTheCheck(() => { void this._host?.syncConversationId(next); }));
        });

        // The host touches the DOM and the custom elements: browser only, never in a server
        // render, where there is no element to drive. Built in ngAfterViewInit (below), so a
        // parent's own ngAfterViewInit, which runs after it, can already call the API; this
        // render hook is the fallback, and does nothing once the host exists.
        afterNextRender(() => this._createHost());
    }

    ngAfterViewInit(): void {
        if (this._isBrowser) this._createHost();
    }

    private elementRef = inject(ElementRef);
    private readonly _injector = inject(Injector);
    private readonly _zone = inject(NgZone);
    private readonly _isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

    /**
     * Template bridge to core's shared `isAwaitingReply` (an Angular template can't
     * call an imported function). One rule for the four wrappers and core itself,
     * so "is this bubble in flight" can't drift between them.
     */
    readonly awaitingReply = isAwaitingReply;
    /** Template bridge to core's `authorTypeOf`: who wrote a message, as the bubble styles it. */
    readonly authorType = authorTypeOf;

    // ── Inputs ───────────────────────────────────────────────────────────────
    //
    // Signal inputs under the same public names as before (`[messages]`, `disabled`,
    // `centerWhenEmpty`…), so no template changes. Where the chat also writes a value
    // itself (the list, the typing line), the input feeds a `linkedSignal`: a parent write
    // resets it, the chat's own writes move it, and neither emits — `messagesChange` is
    // emitted by the host's report only, never by a `set` (which is why this is not a
    // `model()`: a model emits on every write, and an optimistic append must stay silent).

    /** Messages to display. Two-way: `[(messages)]`, with `(messagesChange)` reporting the chat's own changes. */
    readonly messagesInput = input<AparteMessage[]>([], { alias: 'messages' });
    /** Every list the host reported — read only by the render-cache rule below. */
    private readonly _emitted = new WeakSet<AparteMessage[]>();
    /**
     * Under `[(messages)]` each report comes back through the input — possibly an EARLIER one,
     * after the chat appended without reporting (an optimistic append, or core's append right
     * after a flush) — and an echo is not the parent's word: it keeps the local list. The host
     * tells them apart (`takeEcho`), the rule React, Vue and Svelte apply, so a list the parent
     * restores later (a reopened conversation, an undo) is applied. Before the host exists
     * nothing was reported, so the input is taken as it is.
     *
     * A list that comes with another [conversationId] is not applied: the conversation says what
     * it holds (`syncConversationId`).
     */
    readonly messages = linkedSignal<{ list: AparteMessage[]; id: string | null }, AparteMessage[]>({
        source: () => ({ list: this.messagesInput(), id: this.conversationIdInput() ?? null }),
        computation: (next, previous) => {
            // A session given from the start says what the first render holds, a server's included.
            if (!previous) return next.list.length > 0 ? next.list : [...(untracked(() => this.session()?.getMessages()) ?? next.list)];
            if (next.list === previous.source.list) return previous.value;
            const echo = this._host?.takeEcho(next.list) ?? false;
            return echo || (this._host && next.id !== previous.source.id) ? previous.value : next.list;
        },
    });

    /** Input placeholder text */
    readonly placeholder = input<string>('Type a message...');

    /** Whether the input is disabled */
    readonly disabled = input(false, { transform: booleanAttribute });

    /** When false, Shift+Enter submits and a bare Enter inserts a newline. */
    readonly submitOnEnter = input<boolean, unknown>(true, { transform: onUnlessFalse });
    /** Where a key goes when it is typed while no field has the caret: `chat` (the default) returns it to the input after a click or a selection in the chat, `page` from anywhere in the page, `off` never. */
    readonly typeToFocus = input<AparteTypeToFocus>('chat');
    /** A key that stops the reply being written while the focus is in the composer, as Stop does: `'Escape'`. None by default; a key that something inside took first (the `/` menu, a select, a question) stays theirs. */
    readonly stopKey = input<string | undefined>(undefined);
    /** ArrowUp in an empty composer opens your last message for editing wherever the `edit` bubble action is on; `'off'` turns the key off. Default `'on'`. */
    readonly editLastKey = input<'on' | 'off'>('on');

    /**
     * Opt in to the "centered composer when empty" layout: the composer sits
     * vertically centered with the `[slot='empty-state']` content above it while
     * the list is empty, then slides to the bottom on the first message (~0.3s).
     * Off by default — additive (adds the `--auto-center` modifier + a
     * `data-aparte-empty` attribute the shipped `aparte.css` recipe keys off).
     */
    readonly centerWhenEmpty = input(false, { transform: booleanAttribute });

    /**
     * The conversation is on its way: the viewport draws two skeleton turns, the empty
     * state stays off and the composer is disabled until it lands. The conversation
     * controller sets this itself while it fetches through your adapter's `loadFull()`;
     * the input is for a wait of your own. Off by default.
     */
    readonly loading = input(false, { transform: booleanAttribute });
    /** The controller's wait (a conversation fetched through the adapter). */
    readonly hostLoading = signal<boolean>(false);
    readonly waiting = computed(() => this.loading() || this.hostLoading());
    /** Bumped on every config change, so the two locale strings below follow a language switch under OnPush. */
    private readonly _localeTick = signal(0);
    /**
     * True until the host is built — on the server always, and in the browser only while Angular
     * hydrates the server's HTML: the host element is then the one the server sent, still carrying
     * the attribute. A client-only render holds nothing, so a component projected into the empty
     * state (built in an @if, after the host binding) talks to live elements in its own
     * ngAfterViewInit, which runs before this component's.
     */
    protected readonly hydrating = signal(
        !this._isBrowser || (this.elementRef.nativeElement as HTMLElement).hasAttribute('defer-hydration'),
    );
    private _unsubscribeLocale?: () => void;
    get loadingText(): string { this._localeTick(); return (this.config() ?? aparteGlobalConfig).t('loadingConversation'); }

    /**
     * Class(es) merged onto the INNER `.aparte-chat-container`, not onto this
     * component's own `<aparte-chat>` host.
     *
     * The other three wrappers have no such host: their root IS the container, so a
     * consumer's `className` / `class` lands on the div that carries
     * `.aparte-chat-container`, `[overlay-composer]` and `[data-aparte-empty]` — the
     * three selectors core's shell recipe keys on. Here a class written on the tag
     * lands one level above them, so overriding the shell needed a descendant
     * selector on Angular alone. This input is that parity. Additive: the recipe's
     * own classes stay.
     */
    readonly containerClass = input('', { alias: 'containerClass', transform: (val: string | null | undefined) => val ?? '' });

    /** Inline style for the same div — a string or a `{ prop: value }` map. */
    readonly containerStyle = input(null, {
        alias: 'containerStyle',
        transform: (val: string | Record<string, string> | null | undefined) => val ?? null,
    });

    /**
     * Overlay the composer on the transcript (the ChatGPT anatomy): the scroll
     * surface spans the whole column, the scrollbar runs edge to edge, and the
     * composer floats over it. Bound on the INNER `.aparte-chat-container` — that
     * div is this wrapper's shell (the viewport is its child, not the host's), and
     * core's recipe and the viewport's measurement both key on the attribute
     * there. It can change after mount: the viewport follows the attribute.
     */
    readonly overlayComposer = input(false, { transform: booleanAttribute });

    /**
     * The order of the parts of the message box: `'inline'`, one line, Attach, the text, the toolbar,
     * then Send; `'stacked'`, the text over a row that holds the rest; `'under'`, one line with the
     * toolbar under the box; `'dock'`, stacked, from side to side with no frame. It can change after
     * mount: what is typed stays. Default `'inline'`: Angular cannot tell whether you project a `[slot='toolbar']`,
     * so with one, write `composerLayout="stacked"` to have it under the text. With a
     * `[slot='composer']` of your own, the order is the one you wrote, and `'dock'` still takes its frame off.
     */
    readonly composerLayout = input<AparteComposerLayout>('inline');
    protected readonly over = computed(() => this.composerLayout() === 'stacked' || this.composerLayout() === 'dock');

    /**
     * How the messages stand: `'reply'`, yours at the end of the column and the reply across it;
     * `'bubbles'`, a bubble on each side; `'log'`, who spoke and when in a margin, the words of both in
     * one column. The colours stay your theme's. It can change at any time. Default: `'reply'`.
     */
    readonly messageLayout = input<AparteMessageLayout>();

    /**
     * Add the file picker + chips strip to the default composer shell. **Off by
     * default**, because the capability needs a host that consumes the files: an
     * `AparteClient` inlines them per its `rawFileInject` option, but if you drive
     * your own loop you must read `event.files` on `(messageSent)` — otherwise the
     * file the user deliberately attached is dropped in silence. No effect when you
     * project a `[slot='composer']` (drop `<aparte-composer-add-attachment>` and
     * `<aparte-composer-attachments>` in it yourself).
     */
    readonly attachments = input(false, { transform: booleanAttribute });

    /**
     * Render the `<aparte-elicitation>` presenter inside the host — on by default, as
     * it is in `<aparte-chat>`: the built-in approval gate and `requestUserInput()`
     * ask through it, and it renders nothing until something asks. Set it to `false`
     * when you mount a presenter of your own (`setElicitationPresenter`) or place the
     * element yourself.
     */
    readonly elicitation = input<boolean, unknown>(true, { transform: onUnlessFalse });

    /** Whether the assistant is currently typing/streaming. The host turns it off on the first token. */
    readonly isTypingInput = input(false, { alias: 'isTyping', transform: booleanAttribute });
    readonly isTyping = linkedSignal<boolean>(() => this.isTypingInput());

    /** Text to show in the typing status */
    readonly typingText = input<string | undefined>(undefined);
    /** The status line's word: the input, else the locale's, like the rest of the chat. */
    get typingLabel(): string { this._localeTick(); return this.typingText() ?? (this.config() ?? aparteGlobalConfig).t('typing'); }

    /** Duration in ms to freeze spacer recalculation after a conversation swap. Read when the host is created. */
    readonly layoutTransitionMs = input(0, { transform: numberAttribute });

    /**
     * Active conversation id. When provided, the host attaches an
     * `AparteConversationController` that loads/persists messages via the
     * `AparteConversationManager` registered in `aparteGlobalConfig`. Setting a different id
     * mid-stream aborts the previous request; `null` deselects.
     */
    readonly conversationIdInput = input<string | null | undefined>(undefined, { alias: 'conversationId' });

    /**
     * Instance {@link AparteConfig} for this chat. When set, aparté components
     * inside resolve THIS config instead of `aparteGlobalConfig`, so
     * several independently-configured chats can coexist on one page. Omit for the
     * global config. A new one is applied once the turn in flight has ended, the
     * messages kept.
     */
    readonly config = input<AparteConfig | undefined>(undefined);

    /**
     * The session this chat shows, from `injectChatSession`, or one the app made and
     * keeps. It answers in place of an `AparteClient`, and holds the messages and the conversation: a
     * `conversationId` and a first list given beside it are not read. Another one given here takes its
     * place, and the one before goes on, unseen.
     */
    readonly session = input<AparteChatSession | undefined>(undefined);

    /**
     * Render your OWN element per message in place of `<aparte-chat-bubble>`.
     * Opt-in — provide a `<ng-template let-message>` and pass its ref, or write the
     * template as content with {@link AparteBubbleDirective} (`<ng-template aparteBubble
     * let-message>`); this input wins when both are given. Driven by the reactive
     * `messages()` signal, so it updates live during streaming. The built-in action bar
     * (retry/edit/branch) belongs to the native bubble; a custom bubble owns whatever it wires.
     * @example
     * <aparte-chat [bubbleTemplate]="tpl" />
     * <ng-template #tpl let-message>{{ message.content }}</ng-template>
     */
    readonly bubbleTemplate = input<TemplateRef<{ $implicit: AparteMessage }> | undefined>(undefined);
    /** The `<ng-template aparteBubble>` written as content, if any. */
    readonly bubbleDirective = contentChild(AparteBubbleDirective);

    // ── Outputs ────────────────────────────────────────────────────────────
    //
    // Every event of the chat — `(messageSent)`, `(linkClick)`, `(retry)`… — is an output of
    // `AparteChatEvents`, the base generated from `<aparte-chat>`'s `@fires`, and reaches it
    // through `forwardChatEvents` once the host exists. What is declared here is what the
    // host reports back to the framework, which no DOM event carries.

    /** Emitted when messages are updated internally (e.g. by AparteClient) */
    readonly messagesChange = output<AparteMessage[]>();
    /** Emitted when a message is added internally (e.g. by appendMessage) */
    readonly messageAppended = output<AparteMessage>();
    /** The typing/"thinking" indicator toggled (the host flips it off on the first streamed token). */
    readonly typingChange = output<boolean>();
    /** Emitted when the controller lazily creates a conversation on first send. */
    readonly conversationCreated = output<string>();

    // ── View Children ────────────────────────────────────────────────────────
    @ViewChild('viewport') viewportRef?: ElementRef<HTMLElement>;
    @ViewChild('input') inputRef?: ElementRef<HTMLElement>;
    @ViewChildren('bubble') bubbleRefs!: QueryList<ElementRef<HTMLElement>>;

    // ── Private State ────────────────────────────────────────────────────────
    /** Mirror of the host's streaming target id (drives `isStreaming`). */
    private readonly _streamingId = signal<string | null>(null);
    /** Computed: is currently streaming */
    readonly isStreaming = computed(() => this._streamingId() !== null);

    /** rAF id used to coalesce rapid signal updates during streaming */
    private _syncRafId: number | null = null;

    /** The framework-agnostic chat-host orchestrator (created after the first render, in the browser). */
    private _host?: AparteChatHost;
    private _unbindHost?: () => void;
    /** Takes the chat's event listeners off the host again. */
    private _offChatEvents?: () => void;
    /** QueryList.changes subscription — released in ngOnDestroy so SPA route
     *  churn doesn't leak a live subscription per mount. */
    private _bubbleRefsSub?: { unsubscribe(): void };
    /** Set by ngOnDestroy: an afterNextRender that lands after a destroy must not build a host. */
    private _destroyed = false;

    /**
     * The app's own check is under way: its view is made, or an input changed. A list reported meanwhile (a conversation
     * already in memory opens at once) is told at the end of that render: a plain field the app binds would change under
     * the check (NG0100 in development). Not in a microtask, which zone.js may run in the middle of it.
     */
    private _checking = false;
    private readonly _untold: AparteMessage[][] = [];
    private _inTheCheck(run: () => void): void {
        this._checking = true;
        try { run(); } finally { this._checking = false; }
    }
    private _tell(list: AparteMessage[]): void {
        if (!this._checking && this._untold.length === 0) { this.messagesChange.emit(list); return; }
        if (this._untold.push(list) > 1) return;
        const tell = (): void => { for (const one of this._untold.splice(0)) if (!this._destroyed) this.messagesChange.emit(one); };
        // Angular runs that hook outside its zone, and what the app does then is the app's.
        afterNextRender(() => this._zone.run(tell), { injector: this._injector });
    }

    private _createHost(): void {
        if (this._destroyed || this._host) return;
        // The elements a server render left waiting are upgraded first: the host talks to them.
        releaseDeferredHydration(this.elementRef.nativeElement as HTMLElement);
        this.hydrating.set(false);
        this._unsubscribeLocale = (this.config() ?? aparteGlobalConfig).subscribe(() => this._localeTick.update((n) => n + 1));
        const host = this.elementRef.nativeElement as HTMLElement;

        // Ensure a stable id so aparte-composer can reference the host via `target`,
        // letting AparteClient find it without DOM traversal across re-renders.
        if (!host.id) host.id = `aparte-chat-${uuid()}`;
        const composerEl = this.inputRef?.nativeElement;
        if (composerEl) composerEl.setAttribute('target', host.id);

        const binding: AparteChatHostBinding = {
            hostId: host.id,
            host,
            viewport: this.viewportRef?.nativeElement ?? null,
            getMessages: () => this.messages(),
            setMessages: (msgs) => this.messages.set(msgs as AparteMessage[]),
            onMessagesChange: (msgs) => {
                this._emitted.add(msgs as AparteMessage[]);
                this._tell(msgs as AparteMessage[]);
            },
            onMessageAppended: (msg) => this.messageAppended.emit(msg as AparteMessage),
            onTypingChange: (typing) => { this.isTyping.set(typing); this.typingChange.emit(typing); },
            onStreamingChange: (id) => this._streamingId.set(id),
            onLoadingChange: (on) => this.hostLoading.set(on),
            // Sibling-info / deferred work runs after Angular has re-rendered — Angular's
            // own hook for exactly that, which also holds under zoneless.
            afterRender: (cb) => { afterNextRender(cb, { injector: this._injector }); },
            resetComposer: () => {
                (this.inputRef?.nativeElement as unknown as { reset?: () => void })?.reset?.();
            },
        };

        this._host = new AparteChatHost(binding, {
            layoutTransitionMs: this.layoutTransitionMs(),
            conversationId: this.conversationIdInput() ?? null,
            onConversationCreated: (id) => this.conversationCreated.emit(id),
            config: this.config(),
            session: this.session(),
        });
        this._inTheCheck(() => { this._unbindHost = this._host?.bind(); });

        // Every chat event, on its output: listened to outside the zone, and emitted inside
        // it only to an output somebody binds — `aparte-segment-update` comes once per
        // token. After `bind()`, so the host's own listeners on the root run first and a
        // handler reads the chat as the event left it (a finished reply's usage recorded).
        this._offChatEvents = this.forwardChatEvents(host, this._zone);

        // Re-reconcile bubbles whenever Angular's @for materialises/destroys them.
        this._host.syncBubbles();
        this._bubbleRefsSub = this.bubbleRefs.changes.subscribe(() => this._host?.syncBubbles());
    }

    ngOnDestroy(): void {
        this._destroyed = true;
        this._unsubscribeLocale?.();
        this._unsubscribeLocale = undefined;
        if (this._syncRafId !== null) {
            cancelAnimationFrame(this._syncRafId);
            this._syncRafId = null;
        }
        this._offChatEvents?.();
        this._offChatEvents = undefined;
        this._bubbleRefsSub?.unsubscribe();
        this._bubbleRefsSub = undefined;
        this._unbindHost?.();
        this._unbindHost = undefined;
        this._host = undefined;
    }

    // ── Public imperative API (delegates to the host) ──────────────────────────

    /** Append a message optimistically — `{ historical: true }` for one restored from your own store. */
    appendMessage(message: AparteMessage, options?: { historical?: boolean }): void {
        this._host?.appendMessage(message, options);
    }
    /** Atomic update for a message. */
    updateMessage(messageId: string, updates: Partial<AparteMessage>): void {
        this._host?.updateMessage(messageId, updates);
    }
    /** Update the last message content (streaming text). */
    updateLastMessage(content: string, options?: { append?: boolean }): void {
        this._host?.updateLastMessage(content, options);
    }
    /** Add a segment to the last message. */
    addSegment(segment: AparteSegment): void { this._host?.addSegment(segment); }
    /** Update a segment in the last message. */
    updateSegment(segmentId: string, updates: Partial<AparteSegment>): void {
        this._host?.updateSegment(segmentId, updates);
    }
    /** Remove a transient segment. */
    removeSegment(segmentId: string): void { this._host?.removeSegment(segmentId); }
    /** Append content to a segment in the last message. */
    appendToSegment(segmentId: string, content: string): void {
        this._host?.appendToSegment(segmentId, content);
    }
    /** Read the current message list. */
    getMessages(): AparteMessage[] { return this._host?.getMessages() ?? this.messages(); }
    /**
     * Clear all messages + reset state. `{ revokeAttachments: false }` keeps the
     * attachments' object URLs alive — pass it when the same messages are going back.
     */
    clearMessages(options?: { revokeAttachments?: boolean }): void { this._host?.clearMessages(options); }
    /** Scroll the viewport to the latest message. */
    scrollToBottom(): void {
        (this.viewportRef?.nativeElement as unknown as { scrollToBottom?: () => void })?.scrollToBottom?.();
    }
    /**
     * The `<aparte-chat-viewport>` element — for custom scroll handling, an
     * IntersectionObserver, etc. Same `getViewport()` accessor on all four
     * wrappers.
     */
    getViewport(): HTMLElement | null { return this.viewportRef?.nativeElement ?? null; }
    /**
     * The host `<aparte-chat>` element, where every event of the chat arrives. An event core
     * has no output for — a plugin's — is `(aparte-some-event)` on the tag in your template, or
     * `addEventListener` on this.
     */
    getElement(): HTMLElement | null { return (this.elementRef.nativeElement as HTMLElement | undefined) ?? null; }
    /** The chat's `<aparte-composer>` element, for its methods and the events it sends. */
    getComposer(): AparteComposer | null { return (this.inputRef?.nativeElement as AparteComposer | undefined) ?? null; }
    /** Focus the composer input. */
    focusInput(): void {
        (this.inputRef?.nativeElement as unknown as { focus?: () => void })?.focus?.();
    }
    /** Create a new branch from a message (returns the new sibling index). */
    addBranch(messageId: string): number { return this._host?.addBranch(messageId) ?? 0; }
    /** Add a sibling of an existing message (returns the new id). */
    addSiblingOf(existingId: string, newMessage: AparteMessage): string | null {
        return this._host?.addSiblingOf(existingId, newMessage) ?? null;
    }
    /** Remove a message and all descendants (edit flow). */
    truncateFrom(messageId: string): void { this._host?.truncateFrom(messageId); }
    /** Keep up to and including a user message, drop later responses (retry). */
    truncateResponsesAfter(userMessageId: string): void {
        this._host?.truncateResponsesAfter(userMessageId);
    }

    // ── Token streaming (cross-wrapper contract + Observable adapter) ──────────

    /**
     * Inject a token stream for LLM streaming. Takes the cross-wrapper
     * `AsyncIterable<string>` contract (the exact call that works on
     * React/Vue/Svelte) — or an Angular-idiomatic RxJS `Observable<string>`,
     * adapted into the host's agnostic `streamTokens(AsyncIterable)` so the
     * orphan-stream guard + id tracking stay in one place (the host).
     */
    async injectTokenStream(
        messageId: string,
        stream: Observable<string> | AsyncIterable<string>,
    ): Promise<void> {
        if (!this._host) return;
        const tokens = Symbol.asyncIterator in stream
            ? (stream as AsyncIterable<string>)
            : this._observableToAsyncIterable(stream as Observable<string>);
        await this._host.streamTokens(messageId, tokens);
    }

    /** Stop any active token stream. */
    stopTokenStream(): void { this._host?.stopTokenStream(); }

    /**
     * Set the active conversation id imperatively — parity with the other
     * wrappers' handles (the `conversationId` `@Input` remains the declarative
     * path). Delegates to the host, which loads/persists via the registered
     * `AparteConversationManager`.
     */
    setConversationId(id: string | null): Promise<void> {
        return this._host?.setConversationId(id) ?? Promise.resolve();
    }

    /**
     * The conversation this chat shows: the one it opened, or the one its first message is
     * creating; `null` before either. Per chat, unlike `ConversationManagerService.activeId`.
     */
    getConversationId(): string | null {
        return this._host?.getConversationId() ?? null;
    }

    private _observableToAsyncIterable(stream: Observable<string>): AsyncIterable<string> {
        return {
            [Symbol.asyncIterator](): AsyncIterator<string> {
                const buffer: string[] = [];
                let finished = false;
                let failure: unknown = null;
                let pending: {
                    resolve: (r: IteratorResult<string>) => void;
                    reject: (e: unknown) => void;
                } | null = null;
                const settle = () => {
                    if (!pending) return;
                    if (failure !== null) { const p = pending; pending = null; p.reject(failure); return; }
                    if (buffer.length) {
                        const p = pending; pending = null;
                        p.resolve({ value: buffer.shift() as string, done: false });
                        return;
                    }
                    if (finished) {
                        const p = pending; pending = null;
                        p.resolve({ value: undefined as unknown as string, done: true });
                    }
                };
                const sub = stream.subscribe({
                    next: (v) => { buffer.push(v); settle(); },
                    error: (e) => { failure = e; settle(); },
                    complete: () => { finished = true; settle(); },
                });
                return {
                    next(): Promise<IteratorResult<string>> {
                        if (failure !== null) return Promise.reject(failure);
                        if (buffer.length) {
                            return Promise.resolve({ value: buffer.shift() as string, done: false });
                        }
                        if (finished) {
                            return Promise.resolve({ value: undefined as unknown as string, done: true });
                        }
                        return new Promise((resolve, reject) => { pending = { resolve, reject }; });
                    },
                    return(): Promise<IteratorResult<string>> {
                        sub.unsubscribe();
                        // If a consumer is mid-`await next()` on an empty buffer (e.g. the
                        // orphan-stream guard calling `return()` on stop/teardown), settle
                        // that pending promise now with done:true — otherwise it hangs
                        // forever, since unsubscribing means `next` and `complete` will
                        // never fire again to resolve it.
                        if (pending) {
                            const p = pending;
                            pending = null;
                            p.resolve({ value: undefined as unknown as string, done: true });
                        }
                        finished = true;
                        return Promise.resolve({ value: undefined as unknown as string, done: true });
                    },
                };
            },
        };
    }

    /**
     * The composer sent: the next auto-scroll, the one that brings the user's bubble in, is a
     * smooth one. `(messageSent)` is emitted by `forwardChatEvents`, on the host, like every
     * other chat event — emitting it here too would call a handler twice per send.
     */
    onAparteSend(): void {
        (this.viewportRef?.nativeElement as unknown as { requestSmoothScroll?: () => void })
            ?.requestSmoothScroll?.();
    }
}
