import type { Snippet } from 'svelte';
import type { AparteChatSession, AparteComposerLayout, AparteConfig, AparteMessageLayout, AparteTypeToFocus } from '@aparte/core';
import type { AparteMessage } from '../types.js';
import type { AparteChatEventCallbacks } from '../generated/chat-events.js';

/**
 * The props of the Svelte 5 `<AparteChat>`: the same surface as the other three wrappers,
 * in runes — `messages` is bindable, the five places for your own markup are snippets, and
 * every event is a callback prop. The chat's events — `onmessageSent`, `onlinkClick`,
 * `onretry`… — are generated from `<aparte-chat>`'s own list ({@link AparteChatEventCallbacks}):
 * each receives the event's detail, then the event. Declared here are the data, the snippets
 * and what the host reports back (`onmessagesChange` and the three after it).
 */
/**
 * The events a plugin adds to `HTMLElementEventMap` (`aparte-subagent-open`…) as the event
 * attributes Svelte 5 gives them — `onaparte-subagent-open={(event) => …}` — typed by that map.
 */
type AparteElementEventAttributes = {
    [K in Extract<keyof HTMLElementEventMap, `aparte-${string}`> as `on${K}`]?: (event: HTMLElementEventMap[K]) => void;
};

export interface AparteChatProps extends AparteChatEventCallbacks, AparteElementEventAttributes {
    /**
     * Any other `onaparte-*` event — a plugin's whose package is not imported, or your own. The
     * attribute is set on the chat's root element (`getElement()`), where the event arrives.
     */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- any event's detail
    [event: `onaparte-${string}`]: ((event: CustomEvent<any>) => void) | undefined;    /** The host element's `id`, and therefore the `targetId` every event this chat carries. Generated when omitted. */
    id?: string;
    /** The messages on the active path. Bindable: `bind:messages` keeps yours in step with what the chat does. */
    messages?: AparteMessage[];
    placeholder?: string;
    disabled?: boolean;
    /** A waiting line you drive yourself; the chat turns it off on the first streamed token. */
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
    /** Freeze viewport spacer recalculation for this many ms after a conversation swap. */
    layoutTransitionMs?: number;
    /** The composer sits centred, with `emptyState` above it, until the first message. */
    centerWhenEmpty?: boolean;
    /** A wait of your own: skeleton turns, no empty state, composer disabled. */
    loading?: boolean;
    /** Overlay the composer on the transcript. It can change after mount. */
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
    /** The file picker and the chips strip in the default composer. Off by default: your loop must read `files`. */
    attachments?: boolean;
    /** The presenter for questions to the person (approvals, `ask_user`). On by default. */
    elicitation?: boolean;
    /** Extra class names for the root element (`[data-aparte-chat]`). */
    class?: string;
    /** Inline style for the root element. */
    style?: string;
    /** Active conversation id (loads and persists through the registered conversation manager). */
    conversationId?: string | null;
    /** An instance config for this chat. A new one is applied once the turn in flight has ended, the messages kept. */
    config?: AparteConfig;
    /**
     * The session this chat shows, from `createAparteSession`, or one the app made and
     * keeps. It answers in place of an `AparteClient`, and holds the messages and the conversation: a
     * `conversationId` and a first list given beside it are not read. Another one given here takes its
     * place, and the one before goes on, unseen.
     */
    session?: AparteChatSession;

    /** The chat before the first message. */
    emptyState?: Snippet;
    /** The space above the composer. */
    aboveComposer?: Snippet;
    /** The composer, replaced by yours. */
    composer?: Snippet;
    /** What sits beside Send, under the text, or on its line with `composerLayout="inline"`; not drawn when you fill `composer`. */
    toolbar?: Snippet;
    /** Each message, drawn by you. */
    bubble?: Snippet<[AparteMessage]>;

    /**
     * The active path changed. With `bind:messages` you rarely need it. Without `bind:`, a parent
     * that keeps the list writes it back here — `onmessagesChange={(m) => (msgs = m)}` — in the
     * callback itself: a write-back after an `await` arrives later, as the parent's own word.
     */
    onmessagesChange?: (messages: AparteMessage[]) => void;
    /** One message was appended. */
    onmessageAppended?: (message: AparteMessage) => void;
    /** The waiting line toggled. */
    ontypingChange?: (typing: boolean) => void;
    /** The chat created a conversation (persistence). */
    onconversationCreated?: (id: string) => void;
}
