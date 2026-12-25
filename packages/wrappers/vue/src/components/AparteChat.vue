<script setup lang="ts">
import { getCurrentInstance, ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useId, useSlots, toRaw, type ComponentPublicInstance } from 'vue';
import { AparteChatHost, aparteGlobalConfig, authorTypeOf, isAwaitingReply, releaseDeferredHydration, type AparteChatHostBinding, type AparteConfig, type AparteChatSession, type AparteChatImperativeApi, type AparteComposer, type AparteComposerLayout, type AparteMessageLayout, type AparteTypeToFocus } from '@aparte/core';
import type { AparteMessage, AparteSegment } from '../types.js';
import { APARTE_CHAT_EVENT_BINDINGS, type AparteChatEventEmits } from '../generated/chat-events.js';
import { leaveOutlet } from '../internal/outlet.js';

interface Props {
  /**
   * The host element's `id`, and therefore the `targetId` every event this chat
   * dispatches carries. Generated when omitted — but it used to be generated and
   * neither accepted nor exposed, which made `AparteClientOptions.scopeToTargetId`
   * unreachable from this component.
   */
  id?: string;
  /** Optional: omit for an uncontrolled chat (defaults to []); use `v-model:messages` to control. */
  messages?: AparteMessage[];
  placeholder?: string;
  disabled?: boolean;
  isTyping?: boolean;
  typingText?: string;
  /** When false, Shift+Enter submits and a bare Enter inserts a newline. */
  submitOnEnter?: boolean;
  /** Where a key goes when it is typed while no field has the caret: `chat` (the default) returns it to the input after a click or a selection in the chat, `page` from anywhere in the page, `off` never. */
  typeToFocus?: AparteTypeToFocus;
  /** A key that stops the reply being written while the focus is in the composer, as Stop does: `'Escape'`. None by default; a key that something inside took first (the `/` menu, a select, a question) stays theirs. */
  stopKey?: string;
  /** ArrowUp in an empty composer opens your last message for editing wherever the `edit` bubble action is on; `'off'` turns the key off. Default `'on'`. */
  editLastKey?: 'on' | 'off';
  /** Freeze viewport spacer recalculation for this many ms after a conv swap. */
  layoutTransitionMs?: number;
  /**
   * Opt in to the "centered composer when empty" layout: the composer sits
   * vertically centered with the `empty-state` slot above it while the list is
   * empty, then slides to the bottom on the first message (~0.3s). Off by
   * default — additive (adds the `--auto-center` modifier + a `data-aparte-empty`
   * attribute the shipped `aparte.css` recipe keys off).
   */
  centerWhenEmpty?: boolean;
  /**
   * The conversation is on its way: the viewport draws two skeleton turns, the empty
   * state stays off and the composer is disabled until it lands. The conversation
   * controller sets this itself while it fetches through your adapter's `loadFull()`;
   * the prop is for a wait of your own. Off by default.
   */
  loading?: boolean;
  /** Overlay the composer on the transcript: full-column scroll surface, edge-to-edge scrollbar, floating composer. It can change after mount. */
  overlayComposer?: boolean;
  /**
   * The order of the parts of the message box: `'inline'`, one line, Attach, the text, the toolbar,
   * then Send; `'stacked'`, the text over a row that holds the rest; `'under'`, one line with the
   * toolbar under the box; `'dock'`, stacked, from side to side with no frame. It can change after
   * mount: what is typed stays. Default: `'stacked'` with a `toolbar`, `'inline'` without. With a
   * `composer` of your own, the order is the one you wrote, and `'dock'` still takes its frame off.
   */
  composerLayout?: AparteComposerLayout;
  /**
   * How the messages stand: `'reply'`, yours at the end of the column and the reply across it;
   * `'bubbles'`, a bubble on each side; `'log'`, who spoke and when in a margin, the words of both in
   * one column. The colours stay your theme's. It can change at any time. Default: `'reply'`.
   */
  messageLayout?: AparteMessageLayout;
  /**
   * Add the file picker + chips strip to the default composer shell. **Off by
   * default**, because the capability needs a host that consumes the files: an
   * `AparteClient` inlines them per its `rawFileInject` option, but if you drive
   * your own loop you must read `event.files` on `messageSent` — otherwise the file
   * the user deliberately attached is dropped in silence. No effect when you fill
   * the `composer` slot (drop `<aparte-composer-add-attachment>` and
   * `<aparte-composer-attachments>` in it yourself).
   */
  attachments?: boolean;
  /**
   * Render the `<aparte-elicitation>` presenter inside the host — **on by default**,
   * as it is in `<aparte-chat>`: the built-in approval gate and `requestUserInput()`
   * ask through it, and it renders nothing until something asks. Pass `false` when
   * you mount a presenter of your own (`setElicitationPresenter`) or place the
   * element yourself.
   */
  elicitation?: boolean;
  /** Active conversation id (loads/persists via the registered AparteConversationManager). */
  conversationId?: string | null;
  /**
   * Instance {@link AparteConfig} for this chat. When set, aparté components
   * inside resolve THIS config instead of `aparteGlobalConfig`, so
   * several independently-configured chats can coexist on one page. Omit for the
   * global config. A new one is applied once the turn in flight has ended, the
   * messages kept.
   */
  config?: AparteConfig;
  /**
   * The session this chat shows, from `useChatSession`, or one the app made and
   * keeps. It answers in place of an `AparteClient`, and holds the messages and the conversation: a
   * `conversationId` and a first list given beside it are not read. Another one given here takes its
   * place, and the one before goes on, unseen.
   */
  session?: AparteChatSession;
}

const props = withDefaults(defineProps<Props>(), {
  messages: () => [],
  placeholder: 'Type a message...',
  disabled: false,
  isTyping: false,
  typingText: undefined,
  submitOnEnter: true,
  typeToFocus: 'chat',
  stopKey: undefined,
  editLastKey: 'on',
  layoutTransitionMs: 0,
  centerWhenEmpty: false,
  loading: false,
  overlayComposer: false,
  attachments: false,
  elicitation: true,
  conversationId: null,
});

/**
 * What the host reports back to Vue, which no DOM event carries. Every event of the chat —
 * `@message-sent`, `@link-click`, `@retry`… — is an emit of `AparteChatEventEmits`, generated
 * from `<aparte-chat>`'s own list: a listener receives the event's detail, then the event.
 */
interface HostEmits {
  /** Active path changed (branch nav/edit/retry/streaming) — bind back to `messages`. */
  messagesChange: [messages: AparteMessage[]];
  /** Same payload as `messagesChange`, enabling `v-model:messages`. */
  'update:messages': [messages: AparteMessage[]];
  messageAppended: [message: AparteMessage];
  /** The typing/"thinking" indicator toggled (the host flips it off on the first streamed token). */
  typingChange: [isTyping: boolean];
  conversationCreated: [id: string];
}

const emit = defineEmits<AparteChatEventEmits & HostEmits>();

const slots = useSlots();
/** Asked at each render, as a slot is: a toolbar that comes or goes moves the text over its row or back. */
const layout = (): AparteComposerLayout => props.composerLayout ?? (slots.toolbar ? 'stacked' : 'inline');
const over = (): boolean => layout() === 'stacked' || layout() === 'dock';

// useId() (Vue 3.5+) is SSR-stable — server and client agree, no hydration mismatch.
// A caller-supplied `id` wins, so `scopeToTargetId` has something to match; the
// generated one stays SSR-stable for the common case.
const hostId = props.id ?? `aparte-chat-${useId()}`;
const rootRef = ref<HTMLElement>();
// True until mounted — in the server render and in the render that hydrates it. While true the
// root carries `defer-hydration`, so core's elements leave the server's DOM alone until Vue has it.
const hydrating = ref(true);
// The root, handed over by Vue as soon as the chat's tree is in place — hydrated or rendered —
// and BEFORE any onMounted, a slot component's included: a slot's own mount hook runs before
// the chat's, so the elements a server render left waiting are released here, not there, and
// whatever a slot does on mount talks to live elements. A client-only render holds nothing.
const self = getCurrentInstance();
function setRoot(el: Element | ComponentPublicInstance | null): void {
  if (!(el instanceof HTMLElement)) return;
  rootRef.value = el;
  leaveOutlet(el, self);
  releaseDeferredHydration(el);
}
const viewportRef = ref<HTMLElement>();
const composerRef = ref<HTMLElement>();
// A session given from the start says what the first render holds, a server's included.
const internalMessages = ref<AparteMessage[]>([...(props.session && props.messages.length === 0 ? toRaw(props.session).getMessages() : props.messages)]);
const typingActive = ref(props.isTyping);

let host: AparteChatHost | null = null;
let teardown: (() => void) | null = null;

// A send from the composer makes the next auto-scroll, the one that brings the user's bubble
// in, a smooth one. `messageSent` is emitted below, with every other event.
function onSend() {
  (viewportRef.value as unknown as { requestSmoothScroll?: () => void })?.requestSmoothScroll?.();
}

// Every event of the chat, from the table generated out of `<aparte-chat>`'s own list: one
// listener per event on the root, where they all arrive (the parts' bubble up to it, the turn's
// lifecycle is sent on it), each emitting the detail and then the event — the event is what
// puts `preventDefault()` in reach. Added once the host is bound, so the host's own listeners on
// the root run first and a listener reads the chat as the event left it.
const emitEvent = emit as (name: string, detail: unknown, event: Event) => void;
const forwarded = APARTE_CHAT_EVENT_BINDINGS.map(({ type, emit: name }) => ({
  type,
  listener: (event: Event) => emitEvent(name, (event as CustomEvent).detail, event),
}));

// The controller's wait (a conversation fetched through the adapter) OR the consumer's.
const hostLoading = ref(false);
const waiting = computed(() => props.loading || hostLoading.value);
// Bumped on every config change: the two strings below are locale text, and a computed does not
// see the config — a language switch left them in the old language.
const localeTick = ref(0);
let unsubscribeLocale: (() => void) | null = null;
const loadingText = computed(() => (localeTick.value, (props.config ?? aparteGlobalConfig).t('loadingConversation')));
// The status line's word, from the locale like the rest of the chat, unless the prop says.
const typingLabel = computed(() => (localeTick.value, props.typingText ?? (props.config ?? aparteGlobalConfig).t('typing')));

onMounted(() => {
  // The elements a server render left waiting were upgraded in `setRoot`; the attribute
  // the next render would draw goes too.
  hydrating.value = false;
  unsubscribeLocale = (props.config ? toRaw(props.config) : aparteGlobalConfig).subscribe(() => { localeTick.value++; });
  const binding: AparteChatHostBinding = {
    hostId,
    host: rootRef.value as HTMLElement,
    viewport: viewportRef.value ?? null,
    // The messages themselves: Vue's reactive copies are other objects, and the chat holds these.
    getMessages: () => toRaw(internalMessages.value) as AparteMessage[],
    setMessages: (m) => { internalMessages.value = m as AparteMessage[]; },
    onMessagesChange: (m) => {
      emit('messagesChange', m as AparteMessage[]);
      emit('update:messages', m as AparteMessage[]);
    },
    onMessageAppended: (m) => emit('messageAppended', m as AparteMessage),
    onTypingChange: (t) => { typingActive.value = t; emit('typingChange', t); },
    onStreamingChange: () => { /* exposed via isStreaming() */ },
    afterRender: (cb) => { void nextTick(cb); },
    resetComposer: () => (composerRef.value as unknown as { reset?: () => void })?.reset?.(),
    onLoadingChange: (on) => { hostLoading.value = on; },
  };
  host = new AparteChatHost(binding, {
    layoutTransitionMs: props.layoutTransitionMs,
    conversationId: props.conversationId ?? null,
    onConversationCreated: (id) => emit('conversationCreated', id),
    // Unwrap Vue's reactive proxy: the config is a plain class with internal
    // Map registries the host/components must operate on directly, not through a
    // deep reactive proxy (which would wrap those Maps and break lookups).
    config: props.config ? toRaw(props.config) : undefined,
    session: props.session && toRaw(props.session),
  });
  teardown = host.bind();
  host.syncBubbles();
  composerRef.value?.addEventListener('aparte-send', onSend);
  for (const { type, listener } of forwarded) rootRef.value?.addEventListener(type, listener);
});

onBeforeUnmount(() => {
  unsubscribeLocale?.();
  unsubscribeLocale = null;
  composerRef.value?.removeEventListener('aparte-send', onSend);
  for (const { type, listener } of forwarded) rootRef.value?.removeEventListener(type, listener);
  teardown?.();
  teardown = null;
  host = null;
});

// Parent push → internal list, unless it is the host's own report coming back — possibly an
// EARLIER one when the parent lands late; applying it rolled the list back under the host's
// next write. The host tells them apart (`takeEcho`): asked first, always, so a list the parent
// restores later (a reopened conversation) is not mistaken for one. Raw, as a parent's `ref`
// hands the emitted array back wrapped in a reactive proxy.
//
// The conversation id is followed in the same watcher, and first: two watchers promise no order, and
// a parent that changes both at once is not to have its list saved into the conversation it leaves.
// The host opens a new id, unless it is the conversation the chat already shows or is creating: the
// id handed back from `conversationCreated`, or from the manager's `activeId`, which names the new
// conversation before the chat holds it — both arrive while the first reply streams.
watch([() => props.conversationId, () => props.messages] as const, ([id, m], [before, was]) => {
  if (id !== before) void host?.syncConversationId(id ?? null);
  if (m === was) return;
  const raw = toRaw(m);
  const echo = host?.takeEcho(raw) ?? false;
  if (echo || raw === toRaw(internalMessages.value)) return;
  internalMessages.value = [...m];
  if (m.length === 0) host?.clearRenderCache();
});

// Reconcile bubbles after the rendered list changes (host queries the DOM).
watch(internalMessages, () => { void nextTick(() => host?.syncBubbles()); });

watch(() => props.isTyping, (t) => { typingActive.value = t; });
// A new `config`: the host moves the chat to it once the turn in flight has ended, and the two
// locale strings follow the new one's language.
// Another session: raw, as the config is — the one the app holds is the one `sessionOf` gives back.
watch(() => props.session, (next) => { host?.setSession(next && toRaw(next)); });
watch(() => props.config, (c) => {
  const next = c ? toRaw(c) : undefined;
  host?.setConfig(next);
  if (!host) return;
  unsubscribeLocale?.();
  unsubscribeLocale = (next ?? aparteGlobalConfig).subscribe(() => { localeTick.value++; });
  localeTick.value++;
});

// ── Imperative API (forwards to the host) ──
const appendMessage = (m: AparteMessage, o?: { historical?: boolean }) => host?.appendMessage(m, o);
const updateMessage = (id: string, u: Partial<AparteMessage>) => host?.updateMessage(id, u);
const updateLastMessage = (c: string, o?: { append?: boolean }) => host?.updateLastMessage(c, o);
const addSegment = (s: AparteSegment) => host?.addSegment(s);
const updateSegment = (id: string, u: Partial<AparteSegment>) => host?.updateSegment(id, u);
const removeSegment = (id: string) => host?.removeSegment(id);
const appendToSegment = (id: string, c: string) => host?.appendToSegment(id, c);
const getMessages = () => host?.getMessages() ?? internalMessages.value;
const clearMessages = (options?: { revokeAttachments?: boolean }) => host?.clearMessages(options);
const addBranch = (id: string) => host?.addBranch(id) ?? 0;
const addSiblingOf = (id: string, m: AparteMessage) => host?.addSiblingOf(id, m) ?? null;
const truncateFrom = (id: string) => host?.truncateFrom(id);
const truncateResponsesAfter = (id: string) => host?.truncateResponsesAfter(id);
const injectTokenStream = (id: string, tokens: AsyncIterable<string>) =>
  host?.streamTokens(id, tokens) ?? Promise.resolve();
const stopTokenStream = () => host?.stopTokenStream();
const setConversationId = (id: string | null) => host?.setConversationId(id) ?? Promise.resolve();
const getConversationId = () => host?.getConversationId() ?? null;
const scrollToBottom = () => (viewportRef.value as unknown as { scrollToBottom?: () => void })?.scrollToBottom?.();
const focusInput = () => (composerRef.value as unknown as { focus?: () => void })?.focus?.();
const isStreaming = () => host?.isStreaming ?? false;

// `getViewport()` (not a raw `viewport` ref): the same accessor on all four
// wrappers — Svelte 4 can only expose functions, so the shared name is one.
const getViewport = () => viewportRef.value ?? null;
// The root, where every event of the chat arrives — and so where an event core has no emit
// for (a plugin's) is heard: `@aparte-some-event` on `<AparteChat>` falls through to it.
const getElement = () => rootRef.value ?? null;
const getComposer = () => (composerRef.value as AparteComposer | undefined) ?? null;

// `satisfies` makes a dropped or mistyped method a compile error — the canonical
// AparteChatImperativeApi is enforced here, not just aliased for consumers.
defineExpose({
  appendMessage, updateMessage, updateLastMessage, addSegment, updateSegment, removeSegment,
  appendToSegment, getMessages, clearMessages, addBranch, addSiblingOf, truncateFrom,
  truncateResponsesAfter, injectTokenStream, stopTokenStream, setConversationId, getConversationId,
  scrollToBottom, focusInput, isStreaming, getViewport, getElement, getComposer,
} satisfies AparteChatImperativeApi);
</script>

<template>
  <div
    :class="['aparte-chat-container', { 'aparte-chat-container--auto-center': centerWhenEmpty }]"
    data-aparte-chat
    :defer-hydration="hydrating ? '' : null"
    :overlay-composer="overlayComposer ? '' : null"
    :composer-layout="layout()"
    :message-layout="messageLayout"
    :data-aparte-empty="centerWhenEmpty && internalMessages.length === 0 && !waiting ? '' : null"
    :id="hostId"
    :ref="setRoot"
  >
    <aparte-chat-viewport ref="viewportRef" framework-managed="" :loading="waiting ? '' : null">
      <!-- The wait, drawn here because this DOM is Vue's: the kit's skeleton recipe,
           and a line for a screen reader. -->
      <div v-if="waiting" class="aparte-viewport-loading" aria-hidden="true">
        <span class="aparte-skeleton aparte-skeleton--rect aparte-viewport-loading__user"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text"></span>
        <span class="aparte-skeleton aparte-skeleton--text aparte-viewport-loading__last"></span>
      </div>
      <span v-if="waiting" class="aparte-viewport-loading-status aparte-sr-only" role="status">{{ loadingText }}</span>
      <!-- Welcome / placeholder shown inside the viewport while there are no
           messages (a real empty-state region). -->
      <slot v-if="internalMessages.length === 0 && !waiting" name="empty-state" />
      <!-- `bubble` scoped slot renders your OWN element per message in place of
           <aparte-chat-bubble>; driven by the reactive list so it streams live. -->
      <template v-for="m in internalMessages" :key="m.id">
        <slot name="bubble" :message="m">
          <aparte-chat-bubble
            :message-id="m.id"
            :data-role="m.role"
            :data-kind="m.kind ?? (m.compaction ? 'compaction' : undefined)"
            :name="m.author?.name"
            :data-author-type="m.author ? authorTypeOf(m) : undefined"
            :timestamp="m.timestamp"
            :content="m.content"
            :streaming="isAwaitingReply(m) ? '' : null"
          />
        </slot>
      </template>
      <aparte-chat-status :visible="typingActive ? '' : null" :text="typingLabel" />
    </aparte-chat-viewport>

    <!-- The presenter for a request to the human (approval gate, ask_user…). Renders
         nothing until something asks; on by default as in <aparte-chat>. -->
    <aparte-elicitation v-if="elicitation"></aparte-elicitation>

    <!-- Content above the composer (banner, disclaimer, context chip). -->
    <div v-if="$slots['above-composer']" class="aparte-above-composer"><slot name="above-composer" /></div>

    <!-- `.attr` forces attribute-setting, and stays: the attribute IS the state
         core's composer parts read (`getAttribute('placeholder')`, `hasAttribute
         ('disabled')`). Core gained the matching setters in 0.16.12 — before that
         they were getter-only and Vue's default property-set on a custom element
         threw — so this is now a direct write rather than a way around a crash. -->
    <aparte-composer
      ref="composerRef"
      :target="hostId"
      :placeholder.attr="placeholder"
      :disabled.attr="disabled || waiting ? '' : null"
      :submit-on-enter="submitOnEnter ? null : 'false'"
      :type-to-focus="typeToFocus === 'chat' ? null : typeToFocus"
      :stop-key="stopKey || null"
      :edit-last-key="editLastKey === 'off' ? 'off' : null"
    >
      <!-- Custom composer via the `composer` slot; falls back to the default
           shell (input · send, plus the attachment primitives when `attachments`
           is set). Compose the headless aparte-composer-* primitives freely for a
           skin-specific layout. -->
      <slot name="composer">
        <div class="aparte-composer-shell">
          <aparte-composer-attachments v-if="attachments"></aparte-composer-attachments>
          <aparte-composer-input v-if="over()"></aparte-composer-input>
          <div class="aparte-composer-row">
            <aparte-composer-add-attachment v-if="attachments"></aparte-composer-add-attachment>
            <aparte-composer-input v-if="!over()"></aparte-composer-input>
            <!-- What sits beside Send. ONE slot: placement is the DOM order, and
                 `margin-inline-start: auto` pushes a control to the end (a logical
                 property, so it reads correctly in RTL). Nothing is rendered at all when
                 the slot is unused. -->
            <aparte-composer-toolbar v-if="$slots.toolbar && layout() !== 'under'">
              <slot name="toolbar" />
            </aparte-composer-toolbar>
            <aparte-composer-send></aparte-composer-send>
          </div>
        </div>
        <aparte-composer-toolbar v-if="$slots.toolbar && layout() === 'under'">
          <slot name="toolbar" />
        </aparte-composer-toolbar>
      </slot>
    </aparte-composer>
  </div>
</template>
