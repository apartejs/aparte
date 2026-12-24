<script lang="ts">
  import { onMount, onDestroy, tick, createEventDispatcher } from 'svelte';
  import { AparteChatHost, aparteGlobalConfig, authorTypeOf, isAwaitingReply, releaseDeferredHydration, type AparteChatHostBinding, type AparteConfig, type AparteChatSession, type AparteChatImperativeApi, type AparteComposer, type AparteTypeToFocus, uuid } from '@aparte/core';
  import type { AparteMessage, AparteSegment, AparteSendEventDetail, AparteActionEventDetail } from './types.js';
  import { APARTE_CHAT_EVENT_BINDINGS, type AparteChatEventDetails } from './generated/chat-events.js';

  /**
   * The host element's `id`, and therefore the `targetId` every event this chat
   * dispatches carries. Generated when omitted — but it used to be generated and
   * neither accepted nor exposed, which made `scopeToTargetId` unreachable from
   * this component.
   */
  export let id: string | undefined = undefined;
  export let messages: AparteMessage[] = [];
  export let placeholder = 'Type a message...';
  export let disabled = false;
  export let isTyping = false;
  export let typingText: string | undefined = undefined;
  /** When false, Shift+Enter submits and a bare Enter inserts a newline. */
  export let submitOnEnter = true;
  /** Where a key goes when it is typed while no field has the caret: `chat` (the default) returns it to the input after a click or a selection in the chat, `page` from anywhere in the page, `off` never. */
  export let typeToFocus: AparteTypeToFocus = 'chat';
  /** A key that stops the reply being written while the focus is in the composer, as Stop does: `'Escape'`. None by default; a key that something inside took first (the `/` menu, a select, a question) stays theirs. */
  export let stopKey: string | undefined = undefined;
  /** ArrowUp in an empty composer opens your last message for editing wherever the `edit` bubble action is on; `'off'` turns the key off. Default `'on'`. */
  export let editLastKey: 'on' | 'off' = 'on';
  /** Freeze viewport spacer recalculation for this many ms after a conv swap. */
  export let layoutTransitionMs = 0;
  /**
   * Opt in to the "centered composer when empty" layout: the composer sits
   * vertically centered with the `empty-state` slot above it while the list is
   * empty, then slides to the bottom on the first message (~0.3s). Off by
   * default — additive.
   */
  export let centerWhenEmpty = false;
  /**
   * The conversation is on its way: the viewport draws two skeleton turns, the empty
   * state stays off and the composer is disabled until it lands. The conversation
   * controller sets this itself while it fetches through your adapter's `loadFull()`;
   * the prop is for a wait of your own. Off by default.
   */
  export let loading = false;
  // The controller's wait (a conversation fetched through the adapter) OR the consumer's.
  let hostLoading = false;
  $: waiting = loading || hostLoading;
  // Bumped on every config change: the labels below are locale text, and `$:` does not see the
  // config — a language switch left them in the old language. Passing the tick is what makes
  // the two statements re-run.
  let localeTick = 0;
  let unsubscribeLocale: (() => void) | null = null;
  const localeText = (_tick: number, cfg: AparteConfig | undefined, key: 'loadingConversation' | 'typing'): string =>
    (cfg ?? aparteGlobalConfig).t(key);
  $: loadingText = localeText(localeTick, config, 'loadingConversation');
  // The status line's word, from the locale like the rest of the chat, unless the prop says.
  $: typingLabel = typingText ?? localeText(localeTick, config, 'typing');
  /** Overlay the composer on the transcript: full-column scroll surface, edge-to-edge scrollbar, floating composer. It can change after mount. */
  export let overlayComposer = false;
  /**
   * Add the file picker + chips strip to the default composer shell. **Off by
   * default**, because the capability needs a host that consumes the files: an
   * `AparteClient` inlines them per its `rawFileInject` option, but if you drive
   * your own loop you must read `event.files` on `messageSent` — otherwise the file
   * the user deliberately attached is dropped in silence. No effect when you fill
   * the `composer` slot (drop `<aparte-composer-add-attachment>` and
   * `<aparte-composer-attachments>` in it yourself).
   */
  export let attachments = false;
  /**
   * Render the `<aparte-elicitation>` presenter inside the host — on by default, as it
   * is in `<aparte-chat>`: the built-in approval gate and `requestUserInput()` ask
   * through it, and it renders nothing until something asks. Pass `false` when you
   * mount a presenter of your own (`setElicitationPresenter`) or place the element
   * yourself.
   */
  export let elicitation = true;
  /** Extra class names for the root element (`[data-aparte-chat]`), merged after core's own. */
  let className = '';
  export { className as class };
  /** Inline style for the root element (`[data-aparte-chat]`). */
  export let style: string | undefined = undefined;
  /** Active conversation id (loads/persists via the registered AparteConversationManager). */
  export let conversationId: string | null = null;
  /**
   * Instance {@link AparteConfig} for this chat. When set, aparté components
   * inside resolve THIS config instead of `aparteGlobalConfig`, so
   * several independently-configured chats can coexist on one page. Omit for the
   * global config. A new one is applied once the turn in flight has ended, the
   * messages kept.
   */
  export let config: AparteConfig | undefined = undefined;
  /**
   * The session this chat shows, or one the app made and
   * keeps. It answers in place of an `AparteClient`, and holds the messages and the conversation: a
   * `conversationId` and a first list given beside it are not read. Another one given here takes its
   * place, and the one before goes on, unseen.
   */
  export let session: AparteChatSession | undefined = undefined;

  /*
   * Callback props, called with the payload itself, alongside the events below (#47).
   * Svelte 5 documents `createEventDispatcher` as deprecated and recommends callback
   * props; a Svelte 4 consumer keeps `on:` and sees nothing change, a Svelte 5 one
   * never writes `on:` on a component. Both routes fire for the same occurrence, in
   * this order: the callback, then the event. Every event of the chat is a component
   * event (`on:linkClick`…); these two are also callbacks, as they were before the rest
   * existed — the runes component (`@aparte/svelte/runes`) has a callback for each.
   */
  /**
   * A message was sent from the composer; it is already in the thread, so do not append it
   * again. The payload, then the DOM event.
   */
  export let onmessageSent: ((detail: AparteSendEventDetail, event: CustomEvent<AparteSendEventDetail>) => void) | undefined = undefined;
  /** A custom button of a message's action bar (`registerAction()`) was pressed. The payload, then the DOM event. */
  export let onaction: ((detail: AparteActionEventDetail, event: CustomEvent<AparteActionEventDetail>) => void) | undefined = undefined;
  /** Active path changed — the list to bind back to `messages`. */
  export let onmessagesChange: ((messages: AparteMessage[]) => void) | undefined = undefined;
  /** One message was appended. */
  export let onmessageAppended: ((message: AparteMessage) => void) | undefined = undefined;
  /** The typing/"thinking" indicator toggled. */
  export let ontypingChange: ((typing: boolean) => void) | undefined = undefined;
  /** The host created a conversation id (persistence). */
  export let onconversationCreated: ((id: string) => void) | undefined = undefined;

  /*
   * Every event of the chat — `on:messageSent`, `on:linkClick`, `on:retry`… — carries its
   * detail (`AparteChatEventDetails`, generated from `<aparte-chat>`'s own list); the four below
   * are what the host reports back, which no DOM event carries. A listener's `preventDefault()`
   * on a cancelable one reaches the element that sent it.
   */
  const dispatch = createEventDispatcher<AparteChatEventDetails & {
    /** Active path changed (branch nav/edit/retry/streaming) — bind back to `messages`. */
    messagesChange: AparteMessage[];
    messageAppended: AparteMessage;
    /** The typing/"thinking" indicator toggled (the host flips it off on the first streamed token). */
    typingChange: boolean;
    conversationCreated: string;
  }>();

  // Generated client-side in onMount (below): during SSR this stays empty so the
  // server and first client render agree on the id — no hydration mismatch.
  let hostId = '';

  let rootRef: HTMLElement;
  // The server render carries `defer-hydration` on the root, so core's elements leave the
  // server's DOM alone until Svelte has it; onMount releases them. The client never draws it:
  // a client-only render holds nothing, so a slot's component — whose onMount runs before the
  // chat's — talks to live elements. A hydration may take the server's attribute off as it
  // claims the root; the release does not wait for that either.
  const serverRender = typeof window === 'undefined';
  let viewportRef: HTMLElement;
  let composerRef: HTMLElement;
  // A session given from the start says what the first render holds, a server's included.
  let internalMessages: AparteMessage[] = [...(session && messages.length === 0 ? session.getMessages() : messages)];
  let typingActive = isTyping;
  let host: AparteChatHost | null = null;
  let teardown: (() => void) | null = null;

  // A new `config`: the host moves the chat to it once the turn in flight has ended, and the
  // labels follow the new one's language. Through a function, so the statement depends on the
  // prop alone: it runs before mount (no host yet, onMount subscribes), then on each new value.
  // Before the conversation: one of the new config's own is asked of the manager that holds it.
  function followConfig(next: AparteConfig | undefined) {
    if (!host) return;
    host.setConfig(next);
    unsubscribeLocale?.();
    unsubscribeLocale = (next ?? aparteGlobalConfig).subscribe(() => { localeTick += 1; });
    localeTick += 1;
  }
  $: followConfig(config);

  // Conversation id changes (initial value loaded by the host on bind). The host opens it, unless
  // it is the conversation the chat already shows or is creating — the id handed back from
  // `conversationCreated` while the first reply streams. Through a function, so the statement
  // depends on the prop alone: it runs before mount (no host yet), then on each new value. Before
  // the messages: a parent that changes both at once is not to have its list saved into the
  // conversation it leaves.
  function followConversation(next: string | null) { void host?.syncConversationId(next ?? null); }
  $: followConversation(conversationId);
  // Another session (before the mount there is no host: it is created with the first one).
  $: showSession(session);
  function showSession(next: AparteChatSession | undefined) { host?.setSession(next); }

  // Parent push → internal list, unless it is the host's own report coming back: a parent
  // that lands late hands back an EARLIER one, and applying it rolled the list back under the
  // host's next write. The host tells them apart (`takeEcho`), so a list the parent restores
  // later (a reopened conversation) is not mistaken for one.
  let lastProp = messages;
  $: if (messages !== lastProp) {
    lastProp = messages;
    if (!host?.takeEcho(messages)) {
      internalMessages = [...messages];
      if (messages.length === 0) host?.clearRenderCache();
    }
  }

  // Controlled typing indicator (host may flip it off on the first token).
  let lastTyping = isTyping;
  $: if (isTyping !== lastTyping) { lastTyping = isTyping; typingActive = isTyping; }

  // Reconcile bubbles after the rendered list changes (host queries the DOM).
  $: if (host && internalMessages) { void tick().then(() => host?.syncBubbles()); }

  // Composer attributes set imperatively (like Angular's `[attr.x]`), because the
  // attribute IS the state core's composer parts read. Svelte's custom-element
  // binding assigns to *properties*; core gained the matching setters in 0.16.12
  // (before that `placeholder`/`disabled` were getter-only and assigning threw), so
  // this is now a direct write rather than a way around a crash.
  function toggleAttr(el: HTMLElement, name: string, on: boolean, value: string) {
    if (on) el.setAttribute(name, value); else el.removeAttribute(name);
  }
  // The viewport's `loading` too: Svelte 5 sets a template attribute as a PROPERTY when
  // the element has one, and `''` through the setter reads as false — the attribute
  // never appeared (Svelte 4 set the attribute; the svelte5 example caught the drift).
  $: if (viewportRef) toggleAttr(viewportRef, 'loading', waiting, '');
  $: if (composerRef) {
    composerRef.setAttribute('target', hostId);
    composerRef.setAttribute('placeholder', placeholder);
    toggleAttr(composerRef, 'disabled', disabled || waiting, '');
    toggleAttr(composerRef, 'submit-on-enter', !submitOnEnter, 'false');
    toggleAttr(composerRef, 'type-to-focus', typeToFocus !== 'chat', typeToFocus);
    toggleAttr(composerRef, 'stop-key', !!stopKey, stopKey ?? '');
    toggleAttr(composerRef, 'edit-last-key', editLastKey === 'off', 'off');
  }

  // A send from the composer makes the next auto-scroll, the one that brings the user's bubble
  // in, a smooth one. `messageSent` is dispatched below, with every other event.
  function handleSend() {
    (viewportRef as unknown as { requestSmoothScroll?: () => void })?.requestSmoothScroll?.();
  }

  // Every event of the chat, from the table generated out of `<aparte-chat>`'s own list: one
  // listener per event on the root, where they all arrive (the parts' bubble up to it, the
  // turn's lifecycle is sent on it). The two callback props go first, as they always did; the
  // component event carries the detail and says whether a listener cancelled it, and a
  // cancelled one is cancelled at its source. Added once the host is bound, so the host's own
  // listeners on the root run first and a listener reads the chat as the event left it.
  const send = dispatch as (type: string, detail: unknown, options: { cancelable: boolean }) => boolean;
  type Callback = ((detail: unknown, event: Event) => void) | undefined;
  const callbackFor = (name: string): Callback =>
    (name === 'messageSent' ? onmessageSent : name === 'action' ? onaction : undefined) as Callback;
  const forwarded = APARTE_CHAT_EVENT_BINDINGS.map(({ type, name, cancelable }) => ({
    type,
    listener: (event: Event) => {
      const detail = (event as CustomEvent).detail;
      callbackFor(name)?.(detail, event);
      if (!send(name, detail, { cancelable })) event.preventDefault();
    },
  }));

  onMount(() => {
    // The elements a server render left waiting are upgraded first: the host talks to them.
    releaseDeferredHydration(rootRef);
    unsubscribeLocale = (config ?? aparteGlobalConfig).subscribe(() => { localeTick += 1; });
    // A caller-supplied `id` wins, so `scopeToTargetId` has something to match.
    hostId = id ?? `aparte-chat-${uuid()}`;
    // Set the id imperatively (deterministic, like Angular's ngAfterViewInit) rather
    // than waiting on a reactive re-render of `id={hostId}`; the composer target
    // reactive block below picks up the same hostId.
    if (rootRef) rootRef.id = hostId;
    const binding: AparteChatHostBinding = {
      hostId,
      host: rootRef,
      viewport: viewportRef,
      getMessages: () => internalMessages,
      setMessages: (m) => { internalMessages = m as AparteMessage[]; },
      onMessagesChange: (m) => {
        onmessagesChange?.(m as AparteMessage[]);
        dispatch('messagesChange', m as AparteMessage[]);
      },
      onMessageAppended: (m) => { onmessageAppended?.(m as AparteMessage); dispatch('messageAppended', m as AparteMessage); },
      onTypingChange: (t) => { typingActive = t; ontypingChange?.(t); dispatch('typingChange', t); },
      onStreamingChange: () => { /* exposed via isStreaming() */ },
      afterRender: (cb) => { void tick().then(cb); },
      resetComposer: () => (composerRef as unknown as { reset?: () => void })?.reset?.(),
      onLoadingChange: (on) => { hostLoading = on; },
    };
    host = new AparteChatHost(binding, {
      layoutTransitionMs,
      conversationId: conversationId ?? null,
      session,
      onConversationCreated: (id) => { onconversationCreated?.(id); dispatch('conversationCreated', id); },
      config,
    });
    teardown = host.bind();
    host.syncBubbles();
    for (const { type, listener } of forwarded) rootRef?.addEventListener(type, listener);
  });

  onDestroy(() => {
    unsubscribeLocale?.();
    unsubscribeLocale = null;
    for (const { type, listener } of forwarded) rootRef?.removeEventListener(type, listener);
    teardown?.();
    teardown = null;
    host = null;
  });

  // ── Imperative API (bind:this on the component) ──
  export function appendMessage(m: AparteMessage, options?: { historical?: boolean }) { host?.appendMessage(m, options); }
  export function updateMessage(id: string, u: Partial<AparteMessage>) { host?.updateMessage(id, u); }
  export function updateLastMessage(content: string, options?: { append?: boolean }) {
    host?.updateLastMessage(content, options);
  }
  export function addSegment(segment: AparteSegment) { host?.addSegment(segment); }
  export function updateSegment(segmentId: string, updates: Partial<AparteSegment>) {
    host?.updateSegment(segmentId, updates);
  }
  export function removeSegment(segmentId: string) { host?.removeSegment(segmentId); }
  export function appendToSegment(segmentId: string, content: string) {
    host?.appendToSegment(segmentId, content);
  }
  export function getMessages(): AparteMessage[] { return host?.getMessages() ?? internalMessages; }
  export function clearMessages(options?: { revokeAttachments?: boolean }) { host?.clearMessages(options); }
  export function addBranch(messageId: string): number { return host?.addBranch(messageId) ?? 0; }
  export function addSiblingOf(existingId: string, message: AparteMessage): string | null {
    return host?.addSiblingOf(existingId, message) ?? null;
  }
  export function truncateFrom(messageId: string) { host?.truncateFrom(messageId); }
  export function truncateResponsesAfter(userMessageId: string) {
    host?.truncateResponsesAfter(userMessageId);
  }
  export function injectTokenStream(messageId: string, tokens: AsyncIterable<string>): Promise<void> {
    return host?.streamTokens(messageId, tokens) ?? Promise.resolve();
  }
  export function stopTokenStream() { host?.stopTokenStream(); }
  export function setConversationId(id: string | null): Promise<void> {
    return host?.setConversationId(id) ?? Promise.resolve();
  }
  export function getConversationId(): string | null { return host?.getConversationId() ?? null; }
  export function scrollToBottom() {
    (viewportRef as unknown as { scrollToBottom?: () => void })?.scrollToBottom?.();
  }
  /**
   * The `<aparte-chat-viewport>` element — for custom scroll handling, an
   * IntersectionObserver, etc. Same `getViewport()` accessor on all four
   * wrappers.
   */
  export function getViewport(): HTMLElement | null { return viewportRef ?? null; }
  /**
   * The chat's root element (`div[data-aparte-chat]`), where every event of the chat arrives —
   * so where to listen for one core has no `on:` for, a plugin's: `bind:this` the chat, then
   * `getElement()?.addEventListener('aparte-some-event', …)` in `onMount`.
   */
  export function getElement(): HTMLElement | null { return rootRef ?? null; }
  /** The chat's `<aparte-composer>` element, for its methods and the events it sends. */
  export function getComposer(): AparteComposer | null { return (composerRef as AparteComposer | undefined) ?? null; }
  export function focusInput() {
    (composerRef as unknown as { focus?: () => void })?.focus?.();
  }
  export function isStreaming(): boolean { return host?.isStreaming ?? false; }

  // Compile-time parity check: Svelte 4 can't generic-annotate `export function`s,
  // so this never-called factory type-checks that the exported surface matches the
  // canonical AparteChatImperativeApi. A dropped/mistyped method is a build error.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _assertImperativeParity(): AparteChatImperativeApi {
    return {
      appendMessage, updateMessage, updateLastMessage, addSegment, updateSegment, removeSegment,
      appendToSegment, getMessages, clearMessages, addBranch, addSiblingOf, truncateFrom,
      truncateResponsesAfter, injectTokenStream, stopTokenStream, setConversationId, getConversationId,
      scrollToBottom, focusInput, isStreaming, getViewport, getElement, getComposer,
    };
  }
</script>

<div
  class="aparte-chat-container {className}"
  class:aparte-chat-container--auto-center={centerWhenEmpty}
  {style}
  data-aparte-chat
  {...(serverRender ? { 'defer-hydration': '' } : {})}
  {...(overlayComposer ? { 'overlay-composer': '' } : {})}
  data-aparte-empty={centerWhenEmpty && internalMessages.length === 0 && !waiting ? '' : null}
  id={hostId}
  bind:this={rootRef}
>
  <aparte-chat-viewport bind:this={viewportRef} framework-managed="">
    <!-- The wait, drawn here because this DOM is Svelte's: the kit's skeleton recipe,
         and a line for a screen reader. -->
    {#if waiting}
      <div class="aparte-viewport-loading" aria-hidden="true">
        <span class="aparte-skeleton aparte-skeleton--rect aparte-viewport-loading__user"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text aparte-viewport-loading__last"></span>
      </div>
      <span class="aparte-viewport-loading-status aparte-sr-only" role="status">{loadingText}</span>
    {/if}
    <!-- Welcome / placeholder shown inside the viewport while empty. -->
    {#if internalMessages.length === 0 && !waiting}
      <slot name="empty-state" />
    {/if}
    <!-- `bubble` slot renders your OWN element per message in place of
         <aparte-chat-bubble>; driven by the reactive list so it streams live. -->
    {#each internalMessages as m (m.id)}
      <slot name="bubble" message={m}>
        <aparte-chat-bubble
          message-id={m.id}
          data-role={m.role}
          data-kind={m.kind ?? (m.compaction ? 'compaction' : undefined)}
          name={m.author?.name}
          data-author-type={m.author ? authorTypeOf(m) : undefined}
          timestamp={m.timestamp}
          content={m.content}
          streaming={isAwaitingReply(m) ? '' : null}></aparte-chat-bubble>
      </slot>
    {/each}
    <aparte-chat-status visible={typingActive ? '' : null} text={typingLabel}></aparte-chat-status>
  </aparte-chat-viewport>

  <!-- The presenter for a request to the human (approval gate, ask_user…). Renders
       nothing until something asks; on by default as in <aparte-chat>. -->
  {#if elicitation}<aparte-elicitation></aparte-elicitation>{/if}

  <!-- Content above the composer (banner, disclaimer, context chip). -->
  <slot name="above-composer" />

  <aparte-composer
    bind:this={composerRef}
    on:aparte-send={handleSend}
  >
    <!-- Custom composer via the `composer` slot; falls back to the default
         shell (input · send, plus the attachment primitives when `attachments` is
         set). Compose the headless aparte-composer-* primitives freely for a
         skin-specific layout. -->
    <slot name="composer">
      <div class="aparte-composer-shell">
        {#if attachments}<aparte-composer-attachments></aparte-composer-attachments>{/if}
        <div class="aparte-composer-row">
          {#if attachments}<aparte-composer-add-attachment></aparte-composer-add-attachment>{/if}
          <aparte-composer-input></aparte-composer-input>
          <aparte-composer-send></aparte-composer-send>
        </div>
        <!-- The composer's bottom row. ONE slot: placement is the DOM order, and
             `margin-inline-start: auto` pushes a control to the end (a logical
             property, so it reads correctly in RTL). Nothing is rendered at all when
             the slot is unused. -->
        {#if $$slots.toolbar}
          <aparte-composer-toolbar>
            <slot name="toolbar" />
          </aparte-composer-toolbar>
        {/if}
      </div>
    </slot>
  </aparte-composer>
</div>
