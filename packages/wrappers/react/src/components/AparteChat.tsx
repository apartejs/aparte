'use client';

import React, {
    useCallback,
    useEffect,
    useId,
    useRef,
    useState,
    useSyncExternalStore,
    forwardRef,
    useImperativeHandle,
} from 'react';
import { afterReactRender } from '../internal/after-render.js';
import { useOutlet } from '../internal/outlet.js';
import { AparteChatHost, aparteGlobalConfig, authorTypeOf, isAwaitingReply, releaseDeferredHydration, type AparteChatHostBinding, type AparteConfig, type AparteChatSession, type AparteChatImperativeApi, type AparteComposer, type AparteComposerLayout, type AparteMessageLayout, type AparteTypeToFocus } from '@aparte/core';
import type { AparteMessage } from '../types.js';
import { APARTE_CHAT_EVENT_BINDINGS, type AparteChatEventProps } from '../generated/chat-events.js';

/**
 * The props of `<AparteChat>`. Every event of the chat is one of them — `onMessageSent`,
 * `onLinkClick`, `onRetry`… — generated from `<aparte-chat>`'s own list
 * ({@link AparteChatEventProps}): each callback receives the event's detail, then the event.
 * Declared here are the data, the slots and what the host reports back (`onMessagesChange`
 * and the three after it), which no DOM event carries.
 */
export interface AparteChatProps extends AparteChatEventProps {
    /**
     * The host element's `id`, and therefore the `targetId` every event this chat
     * dispatches carries.
     *
     * Generated when omitted, which is the right default — but it used to be
     * generated and neither accepted nor exposed, so
     * `AparteClientOptions.scopeToTargetId` (the documented way to run several
     * independent clients on one page) was unreachable from this component: there
     * was no way to learn the id the client had to match. Angular exposed it; React,
     * Vue and Svelte did not.
     */
    id?: string;

    /**
     * Messages on the active path. **Optional** — omit for an uncontrolled chat
     * that starts empty (defaults to `[]`); pass it together with
     * `onMessagesChange` to control the list from the parent.
     */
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
     * Opt in to the "centered composer when empty" layout: while the message
     * list is empty the composer sits vertically centered with the `emptyState`
     * content above it, then slides to the bottom on the first message (~0.3s).
     * Off by default — purely additive: adds the `aparte-chat-container--auto-center`
     * modifier + a `data-aparte-empty` attribute that the shipped `aparte.css` recipe
     * keys off. No effect unless you also render an `emptyState`.
     */
    centerWhenEmpty?: boolean;
    /**
     * The conversation is on its way: the viewport draws two skeleton turns, the empty
     * state stays off and the composer is disabled until it lands. The conversation
     * controller sets this itself while it fetches through your adapter's `loadFull()`;
     * the prop is for a wait of your own. Off by default.
     */
    loading?: boolean;
    /**
     * Overlay the composer on the transcript (the ChatGPT anatomy): the scroll
     * surface spans the whole column, the scrollbar runs edge to edge, and the
     * composer floats over it. Core measures the floating stack and keeps content,
     * spacer and the scroll button clear of it. It can change after mount.
     */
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
     * your own loop you must read `event.files` in `onMessageSent` — otherwise the
     * file the user deliberately attached is dropped in silence. No effect when you
     * pass your own `composer` (drop `<aparte-composer-add-attachment>` and
     * `<aparte-composer-attachments>` in it yourself).
     */
    attachments?: boolean;
    /**
     * Render the `<aparte-elicitation>` presenter inside the host — **on by default**,
     * as it is in `<aparte-chat>`: the built-in approval gate and `requestUserInput()`
     * ask through it, and it renders nothing until something asks. Pass `false` when
     * you mount a presenter of your own (`setElicitationPresenter`) or place the element
     * yourself. The first consumer to hit this appended the element by hand next to the
     * React tree, guided by a warning that named an `<aparte-chat>` this wrapper does not
     * render.
     */
    elicitation?: boolean;
    /** Extra class names for the root element (`[data-aparte-chat]`), merged after core's own. */
    className?: string;
    /** Inline style for the root element (`[data-aparte-chat]`). */
    style?: React.CSSProperties;
    /**
     * Active conversation id. When set, the wrapper loads/persists via the
     * `AparteConversationManager` registered in `aparteGlobalConfig` (set `null` to deselect).
     */
    conversationId?: string | null;
    /**
     * Custom composer content, rendered inside `<aparte-composer>` in place of the
     * default shell (input · send, plus the attachment primitives when
     * `attachments` is set). Compose the headless
     * `aparte-composer-*` primitives freely — e.g. a skin-specific layout. Omit for
     * the default shell. The `<aparte-composer>` element (and its placeholder /
     * disabled / submit-on-enter behaviour) is always provided by the wrapper.
     */
    composer?: React.ReactNode;
    /**
     * Render your OWN element per message in place of `<aparte-chat-bubble>`.
     * Opt-in — omit for the default bubble. The returned node is driven by the
     * reactive message list, so it updates live during streaming (no need to
     * implement any imperative interface): re-render from `message.content` /
     * `message.segments`. Note the built-in action bar (retry/edit/branch) and
     * the imperative streaming push are the native bubble's — a custom bubble
     * owns whatever it wires (it can dispatch `aparte-retry` etc. or call the
     * wrapper's imperative API).
     */
    renderBubble?: (message: AparteMessage) => React.ReactNode;
    /**
     * Welcome / placeholder content shown INSIDE the viewport while there are no
     * messages (a real "empty state" region, not a workaround via `aboveComposer`).
     * Replaced by the message list on the first message.
     */
    emptyState?: React.ReactNode;
    /**
     * Content rendered ABOVE the composer (e.g. a disclaimer banner, a
     * "scroll to bottom" affordance, a context chip). Ignored when a full
     * custom `composer` replaces the shell.
     */
    aboveComposer?: React.ReactNode;
    /**
     * What sits beside Send — a mode picker, a model selector, a token counter: under the
     * text, or on its line with `composerLayout="inline"`. Rendered inside core's
     * `<aparte-composer-toolbar>`; nothing is rendered at all when you pass nothing.
     *
     * **Placement is the DOM order.** There is no left/center/right slot: put things in
     * the order you want them, and push a control (with everything after it) to the end
     * with `margin-inline-start: auto`. That is a logical property, so the row reads
     * correctly in a right-to-left locale with no extra work.
     *
     * Ignored when a full custom `composer` replaces the shell.
     *
     * @example
     * <AparteChat
     *   messages={messages}
     *   onMessagesChange={setMessages}
     *   toolbar={<>
     *     <ModePicker value={mode} onChange={setMode} />
     *     <ModelSelector style={{ marginInlineStart: 'auto' }} />
     *   </>}
     * />
     */
    toolbar?: React.ReactNode;

    /**
     * Fired when the active message path changes (branch navigation / edit /
     * retry / streaming). Set the result back as the `messages` prop.
     */
    onMessagesChange?: (messages: AparteMessage[]) => void;
    /** Fired when a message is appended internally (e.g. by AparteClient). */
    onMessageAppended?: (message: AparteMessage) => void;
    /** Fired when the typing/"thinking" indicator should toggle. */
    onTypingChange?: (isTyping: boolean) => void;
    /** Fired when the controller lazily creates a conversation on first send. */
    onConversationCreated?: (id: string) => void;

    /**
     * Instance {@link AparteConfig} for this chat. When set, every aparté
     * component rendered inside resolves THIS config instead of the global
     * `aparteGlobalConfig` — letting several independently-configured chats
     * (different providers, tools, renderers) coexist on one page. Omit for the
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

/**
 * The omitted-prop default, hoisted out of the render: a destructuring default
 * `messages = []` is a NEW array on every render, and the parent-push effect below
 * compares by identity — so an uncontrolled `<AparteChat>` applied an empty list on
 * every render, wiping its own thread, and looped. One module-level array is safe to
 * share across instances: it is never mutated (the host replaces the list).
 */
const NO_MESSAGES: AparteMessage[] = [];

/** "Am I hydrating?" as a store React reads: its server snapshot is used for the hydration render. */
const subscribeToNothing = () => () => {};
const isHydrating = () => true;
const isNotHydrating = () => false;

// Side-effect free, so a bundler drops it from an app that imports something else: a
// module-level `AparteChat.displayName = …` would keep it, and its event table, in every bundle.
export const AparteChat = /* @__PURE__ */ Object.assign(/* @__PURE__ */ forwardRef<AparteChatImperativeApi, AparteChatProps>(function AparteChat(
    {
        messages = NO_MESSAGES,
        placeholder = 'Type a message...',
        disabled = false,
        isTyping = false,
        typingText,
        submitOnEnter = true,
        typeToFocus = 'chat',
        stopKey,
        editLastKey = 'on',
        layoutTransitionMs = 0,
        centerWhenEmpty = false,
        loading = false,
        overlayComposer = false,
        composerLayout,
        messageLayout,
        attachments = false,
        elicitation = true,
        className,
        style,
        conversationId = null,
        composer,
        renderBubble,
        emptyState,
        aboveComposer,
        toolbar,
        config,
        session,
        onMessagesChange,
        onMessageAppended,
        onTypingChange,
        onConversationCreated,
        id: providedId,
        // What is left is the chat's event callbacks (`AparteChatEventProps`), read by name.
        ...eventProps
    },
    ref,
) {
    // useId() is SSR-stable (server and client agree), so no hydration mismatch.
    // Strip ':' so the id is also safe in CSS/querySelector, not just getElementById.
    // A caller-supplied id wins, so `scopeToTargetId` has something to match.
    const generatedId = `aparte-chat-${useId().replace(/:/g, '')}`;
    const hostId = providedId ?? generatedId;
    const hostElRef = useRef<HTMLDivElement>(null);
    const drawn = useOutlet(hostElRef);
    // True in the server render and in the render that hydrates it, false in every client render
    // after — and from the first one in an app with no server render. While true the root carries
    // `defer-hydration`, so core's elements leave the server's DOM alone until React has it.
    const hydrating = useSyncExternalStore(subscribeToNothing, isNotHydrating, isHydrating);
    const viewportRef = useRef<HTMLElement>(null);
    const composerRef = useRef<HTMLElement>(null);

    // Authoritative message list lives in a ref (the host reads it synchronously);
    // `renderMessages` state drives the declarative bubble list.
    // A session given from the start says what the first render holds, a server's included.
    const [first] = useState<AparteMessage[]>(() => (session && messages.length === 0 ? [...session.getMessages()] : messages));
    const messagesRef = useRef<AparteMessage[]>(first);
    const [renderMessages, setRenderMessages] = useState<AparteMessage[]>(first);
    const [typingActive, setTypingActive] = useState(isTyping);
    // The controller's wait (a conversation fetched through the adapter) OR the consumer's.
    const [hostLoading, setHostLoading] = useState(false);
    const waiting = loading || hostLoading;
    // The two locale strings this component draws itself, read again on a language switch: a
    // config change re-renders nothing else here. One snapshot, so only a changed string re-renders.
    const labelConfig = config ?? aparteGlobalConfig;
    const readLabels = (): string => `${labelConfig.t('loadingConversation')}\u0000${labelConfig.t('typing')}`;
    const labels = useSyncExternalStore(useCallback((notify) => labelConfig.subscribe(notify), [labelConfig]), readLabels, readLabels);
    const [loadingText = '', localeTyping = ''] = labels.split('\u0000');
    // The status line's word, from the locale like the rest of the chat, unless the prop says.
    const typingLabel = typingText ?? localeTyping;
    const [, setIsStreaming] = useState(false);

    const hostRef = useRef<AparteChatHost | null>(null);
    // The prop as the host last received it: an effect runs once on mount too, and the host
    // took the first value at creation. Whether a NEW value is one to open is the host's call.
    const conversationPropRef = useRef<string | null>(conversationId);
    // The `messages` prop as last received, for the same reason: the host took the first value
    // at creation, and may have replaced it since (a conversation the manager holds is drawn
    // during `bind()`), so the effect's run on mount is no push from the parent.
    const messagesPropRef = useRef<AparteMessage[]>(messages);

    // Keep the latest prop callbacks in a ref so the host's stable binding — and the
    // listeners below — always call the current handlers without recreating either.
    const cbRef = useRef({ ...eventProps, onMessagesChange, onMessageAppended, onTypingChange, onConversationCreated });
    cbRef.current = { ...eventProps, onMessagesChange, onMessageAppended, onTypingChange, onConversationCreated };

    const applyMessages = (m: AparteMessage[]) => {
        messagesRef.current = m;
        setRenderMessages(m);
    };

    // Create the host once after mount — after the elements a server render left waiting are
    // upgraded, since the host talks to them.
    //
    // React runs effects again without unmounting: an `<Activity>` shown again, StrictMode, a keyed
    // element moved under it. The same host is bound again then, which knows the conversation it showed
    // and leaves the draft alone; and one asked for in the same flush never lets go, so a reply goes on.
    const keptRef = useRef<{ readonly h: AparteChatHost; readonly host: HTMLElement; readonly hostId: string; off: (() => void) | null; leaving: boolean } | null>(null);
    useEffect(() => {
        const host = hostElRef.current;
        if (!host) return;
        releaseDeferredHydration(host);
        const leave = (kept: NonNullable<typeof keptRef.current>) => { kept.off?.(); kept.off = null; };
        const release = (kept: NonNullable<typeof keptRef.current>) => () => {
            hostRef.current = null;
            // Out of the page, it is unmounted: let go now, before what takes its place reads the conversation.
            if (!kept.host.isConnected) { leave(kept); return; }
            // Hidden (`<Activity>`), it lets go in a moment: what came is where the view that takes its place reads it.
            kept.h.conversationController?.saveAsItStands();
            kept.leaving = true;
            queueMicrotask(() => { if (kept.leaving) leave(kept); });
        };
        const before = keptRef.current;
        if (before?.host === host && before.hostId === hostId) {
            before.leaving = false;
            before.off ??= before.h.bind();
            hostRef.current = before.h;
            return release(before);
        }
        if (before) leave(before);
        const binding: AparteChatHostBinding = {
            hostId,
            host,
            viewport: viewportRef.current,
            getMessages: () => messagesRef.current,
            setMessages: (m) => applyMessages(m as AparteMessage[]),
            onMessagesChange: (m) => cbRef.current.onMessagesChange?.(m as AparteMessage[]),
            onMessageAppended: (m) => cbRef.current.onMessageAppended?.(m as AparteMessage),
            onTypingChange: (t) => { setTypingActive(t); cbRef.current.onTypingChange?.(t); },
            onStreamingChange: (id) => setIsStreaming(id !== null),
            afterRender: afterReactRender,
            resetComposer: () => (composerRef.current as unknown as { reset?: () => void })?.reset?.(),
            onLoadingChange: (on) => setHostLoading(on),
        };
        const h = new AparteChatHost(binding, {
            layoutTransitionMs,
            conversationId: conversationId ?? null,
            onConversationCreated: (id) => cbRef.current.onConversationCreated?.(id),
            config,
            session,
        });
        hostRef.current = h;
        const kept = keptRef.current = { h, host, hostId, off: h.bind(), leaving: false };
        return release(kept);
        // The host is created once per mount (keyed by the stable hostId); prop
        // changes flow through cbRef / dedicated effects, not by recreating it.
    }, [hostId]);

    // A new `config`: the host moves the chat to it once the turn in flight has ended. On mount
    // it is the one the host was created with, which changes nothing.
    useEffect(() => { hostRef.current?.setConfig(config); }, [config]);
    // And the session, the same way.
    useEffect(() => { hostRef.current?.setSession(session); }, [session]);

    // Conversation id changes (the initial value is loaded by the host on bind). The host opens
    // it, unless it is the conversation the chat already shows or is creating — the id handed
    // back from `onConversationCreated` while the first reply streams. Before the messages: a
    // parent that changes both in one render is not to have its list saved into the conversation
    // it leaves.
    useEffect(() => {
        if (conversationId === conversationPropRef.current) return;
        conversationPropRef.current = conversationId;
        void hostRef.current?.syncConversationId(conversationId ?? null);
    }, [conversationId]);

    // Parent push: sync the prop into the authoritative list — unless it is the host's own
    // report coming back. In controlled mode the prop comes back as one of them — and, when
    // the parent's render lands after the host's next write (WebKit commits React after the
    // host's frame), as an EARLIER one. An echo is not the parent's word: applying it rolled
    // the list back, the host built its next writes on it, and a finished reply lost its text
    // and its tool rows. The host tells them apart (`takeEcho`): asked first, always, so a
    // list the parent restores later is not mistaken for one.
    useEffect(() => {
        const echo = hostRef.current?.takeEcho(messages) ?? false;
        const received = messages === messagesPropRef.current;
        messagesPropRef.current = messages;
        if (echo || received || messages === messagesRef.current) return;
        applyMessages(messages);
        if (messages.length === 0) hostRef.current?.clearRenderCache();
    }, [messages]);

    // Reconcile bubbles whenever the rendered list changes (the host queries the
    // DOM for `<aparte-chat-bubble message-id>` elements and pushes segments).
    useEffect(() => { hostRef.current?.syncBubbles(); }, [renderMessages]);

    // Controlled typing indicator: reflect the prop, while the host may flip it
    // off internally on the first streamed token.
    useEffect(() => { setTypingActive(isTyping); }, [isTyping]);

    // A send from the composer makes the next auto-scroll, the one that brings the user's
    // bubble in, a smooth one. `onMessageSent` is called below, with every other event.
    useEffect(() => {
        const composer = composerRef.current;
        if (!composer) return;
        const onSend = () => (viewportRef.current as unknown as { requestSmoothScroll?: () => void })?.requestSmoothScroll?.();
        composer.addEventListener('aparte-send', onSend);
        return () => composer.removeEventListener('aparte-send', onSend);
    }, []);

    // Every event of the chat, from the table generated out of `<aparte-chat>`'s own list: one
    // listener per event on the root, where they all arrive (the parts' bubble up to it, the
    // turn's lifecycle is sent on it). Each calls the prop as it is NOW, through `cbRef`, so a
    // new handler takes no new subscription; it hands over the detail, then the event, which
    // is what puts `preventDefault()` in reach. Declared after the host's effect, and keyed the
    // same, so the host's own listeners on the root always run first — a new id rebinds both,
    // in this order — and a handler reads the chat as the event left it.
    useEffect(() => {
        const root = hostElRef.current;
        if (!root) return;
        const offs = APARTE_CHAT_EVENT_BINDINGS.map(({ type, prop }) => {
            const listener = (event: Event): void => {
                const handler = cbRef.current[prop] as ((detail: unknown, event: Event) => void) | undefined;
                handler?.((event as CustomEvent).detail, event);
            };
            root.addEventListener(type, listener);
            return () => root.removeEventListener(type, listener);
        });
        return () => { for (const off of offs) off(); };
    }, [hostId]);

    // Set as ATTRIBUTES, because the attribute IS the state core's composer parts
    // read. React 19 assigns a matching prop as a PROPERTY on a custom element; core
    // gained the matching setters in 0.16.12 (before that these were getter-only and
    // the assignment threw, taking the render down), so this is now a direct write
    // rather than a way around a crash — and it is the only writer, since the JSX
    // below declares neither.
    useEffect(() => {
        const composer = composerRef.current;
        if (!composer) return;
        composer.setAttribute('placeholder', placeholder);
        if (disabled || waiting) composer.setAttribute('disabled', '');
        else composer.removeAttribute('disabled');
    }, [placeholder, disabled, waiting]);
    // Same story for the viewport's `loading`: React 19 would set it as a PROPERTY, and
    // `''` through the setter reads as false. The attribute is what the element reads.
    useEffect(() => {
        viewportRef.current?.toggleAttribute('loading', waiting);
    }, [waiting]);

    useImperativeHandle(ref, (): AparteChatImperativeApi => ({
        appendMessage: (m, o) => hostRef.current?.appendMessage(m, o),
        updateMessage: (id, u) => hostRef.current?.updateMessage(id, u),
        updateLastMessage: (c, o) => hostRef.current?.updateLastMessage(c, o),
        addSegment: (s) => hostRef.current?.addSegment(s),
        updateSegment: (id, u) => hostRef.current?.updateSegment(id, u),
        removeSegment: (id) => hostRef.current?.removeSegment(id),
        appendToSegment: (id, c) => hostRef.current?.appendToSegment(id, c),
        getMessages: () => hostRef.current?.getMessages() ?? messagesRef.current,
        clearMessages: (o) => hostRef.current?.clearMessages(o),
        addBranch: (id) => hostRef.current?.addBranch(id) ?? 0,
        addSiblingOf: (id, m) => hostRef.current?.addSiblingOf(id, m) ?? null,
        truncateFrom: (id) => hostRef.current?.truncateFrom(id),
        truncateResponsesAfter: (id) => hostRef.current?.truncateResponsesAfter(id),
        injectTokenStream: (id, tokens) => hostRef.current?.streamTokens(id, tokens) ?? Promise.resolve(),
        stopTokenStream: () => hostRef.current?.stopTokenStream(),
        setConversationId: (id) => hostRef.current?.setConversationId(id) ?? Promise.resolve(),
        getConversationId: () => hostRef.current?.getConversationId() ?? null,
        scrollToBottom: () => (viewportRef.current as unknown as { scrollToBottom?: () => void })?.scrollToBottom?.(),
        focusInput: () => (composerRef.current as unknown as { focus?: () => void })?.focus?.(),
        isStreaming: () => hostRef.current?.isStreaming ?? false,
        getViewport: () => viewportRef.current,
        getElement: () => hostElRef.current,
        getComposer: () => composerRef.current as AparteComposer | null,
    }), []);

    // `false` is what `condition && <Row />` gives, and draws nothing.
    const bar = toolbar != null && toolbar !== false && <aparte-composer-toolbar>{toolbar}</aparte-composer-toolbar>;
    const layout = composerLayout ?? (bar ? 'stacked' : 'inline');
    const over = layout === 'stacked' || layout === 'dock';

    return (
        <div
            className={`aparte-chat-container${centerWhenEmpty ? ' aparte-chat-container--auto-center' : ''}${className ? ` ${className}` : ''}`}
            style={style}
            data-aparte-chat=""
            {...(hydrating ? { 'defer-hydration': '' } : {})}
            {...(overlayComposer ? { 'overlay-composer': '' } : {})}
            composer-layout={layout}
            message-layout={messageLayout}
            data-aparte-empty={centerWhenEmpty && renderMessages.length === 0 && !waiting ? '' : undefined}
            id={hostId}
            ref={hostElRef}
        >
            <aparte-chat-viewport ref={viewportRef as React.Ref<HTMLElement>} framework-managed="">
                {/* The wait, drawn here because this DOM is React's: the kit's skeleton recipe, and a line for a screen reader. */}
                {waiting && (
                    <div className="aparte-viewport-loading" aria-hidden="true">
                        <span className="aparte-skeleton aparte-skeleton--rect aparte-viewport-loading__user" />
                        <span className="aparte-skeleton aparte-skeleton--text" />
                        <span className="aparte-skeleton aparte-skeleton--text" />
                        <span className="aparte-skeleton aparte-skeleton--text" />
                        <span className="aparte-skeleton aparte-skeleton--text aparte-viewport-loading__last" />
                    </div>
                )}
                {waiting && <span className="aparte-viewport-loading-status aparte-sr-only" role="status">{loadingText}</span>}
                {renderMessages.length === 0 && !waiting && emptyState}
                {renderMessages.map((m) => (
                    renderBubble
                        ? <React.Fragment key={m.id}>{renderBubble(m)}</React.Fragment>
                        : (
                            <aparte-chat-bubble
                                key={m.id}
                                message-id={m.id}
                                data-role={m.role}
                                data-kind={m.kind ?? (m.compaction ? 'compaction' : undefined)}
                                name={m.author?.name}
                                data-author-type={m.author ? authorTypeOf(m) : undefined}
                                timestamp={m.timestamp}
                                content={m.content}
                                streaming={isAwaitingReply(m) ? '' : undefined}
                            />
                        )
                ))}
                <aparte-chat-status visible={typingActive ? '' : undefined} text={typingLabel} />
            </aparte-chat-viewport>

            {elicitation && <aparte-elicitation />}

            {aboveComposer != null && aboveComposer !== false && <div className="aparte-above-composer">{aboveComposer}</div>}

            <aparte-composer
                ref={composerRef as React.Ref<HTMLElement>}
                target={hostId}
                submit-on-enter={submitOnEnter ? undefined : 'false'}
                type-to-focus={typeToFocus === 'chat' ? undefined : typeToFocus}
                stop-key={stopKey || undefined}
                edit-last-key={editLastKey === 'off' ? 'off' : undefined}
            >
                {composer ?? (
                    <>
                        <div className="aparte-composer-shell">
                            {attachments && <aparte-composer-attachments />}
                            {over && <aparte-composer-input />}
                            <div className="aparte-composer-row">
                                {attachments && <aparte-composer-add-attachment />}
                                {!over && <aparte-composer-input />}
                                {layout !== 'under' && bar}
                                <aparte-composer-send />
                            </div>
                        </div>
                        {layout === 'under' && bar}
                    </>
                )}
            </aparte-composer>
            {drawn}
        </div>
    );
}), { displayName: 'AparteChat' });
