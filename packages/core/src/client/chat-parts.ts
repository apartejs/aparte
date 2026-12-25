/**
 * The clients started on this page, and which chats each one answers: read by every client, so that
 * a chat is answered by one of them, and by `sessionOf`, which asks for what a chat is made of.
 */
import { aparteGlobalConfig, type AparteConfig } from '../config/aparte-config.js';
import { attachConfig, resolveConfig } from '../config/config-context.js';
import { configNear } from '../config/config-slot.js';
import type { ChatSession } from '../session/chat-session.js';
import type { ChatParts } from '../session/create-chat-session.js';
import type { AparteChatSession } from '../types/session.js';
import { chatBoundaryOf } from '../utils/chat-boundary.js';
import { drawnByAnother } from '../utils/other-version.js';

/** The public session of a chat of the page, once `sessionOf` made one. One per turn code, so one per conversation. */
export const sessionsMade = new WeakMap<ChatSession, AparteChatSession>();

/** A turn under way: whose it is, and the conversation it is in. */
export interface Turn { readonly turn: ChatSession; readonly config: AparteConfig; readonly conversationId: string | null }
const turns = new Map<ChatSession, Turn>();
/** A turn is under way. */
export function underWay(turn: Turn): void { turns.set(turn.turn, turn); }
/** Or is no more. */
export function turnOver(turn: ChatSession): void { turns.delete(turn); }
/**
 * The turns under way on the page in the chats of `config`, or that keep their conversations where it does,
 * whichever client runs them: a page that takes the place of another may have a client of its own.
 */
export function turnsUnder(config: AparteConfig): Turn[] {
    const manager = config.getConversationManager();
    return [...turns.values()].filter((one) => one.config === config || (manager !== undefined && one.config.getConversationManager() === manager));
}

/** A started client, as the rest of the page needs to know it. */
export interface StartedClient {
    readonly config: AparteConfig;
    /** On the config of the page: it answers every chat nobody else claims. */
    readonly page: boolean;
    /** The one chat it answers, when it was given one. */
    readonly scope?: string;
    /** Not a client: a session the app gave a chat, which answers that chat. */
    readonly given?: true;
    /**
     * What a chat it answers is made of, for the messages it shows NOW. `null`: no store holds it, an
     * element of the app's own. Absent on a client of a 1.x: a widget brings its own copy of core.
     */
    partsOf?(chat: Element): ChatParts | null;
}

const GIVEN = Symbol.for('aparte.givenSession');
type Holds = { [GIVEN]?: AparteChatSession };
/** The app gave `chat` a session to show (`attachSession`). Returns what takes it back. */
export function giveSession(chat: Element, session: AparteChatSession): () => void {
    (chat as Holds)[GIVEN] = session;
    return () => { if ((chat as Holds)[GIVEN] === session) delete (chat as Holds)[GIVEN]; };
}
/** The session the app gave the chat `node` is in, if it gave one: it answers that chat, and nobody else does. */
export function givenSession(node: Element | null | undefined): AparteChatSession | null {
    return (chatBoundaryOf(node) as Holds | null)?.[GIVEN] ?? (node as Holds | null | undefined)?.[GIVEN] ?? null;
}

const KEEPS = Symbol.for('aparte.chatKeeps.2');
/** What keeps the conversations of a chat, as a session given to it needs to know it. */
export interface ChatKeeps {
    /** The chat shows something else from now on: what it kept is left, as for another conversation. */
    away(): void;
    /** It is the chat's again, empty. */
    back(): void;
}
/** Let {@link keepsOf} find what keeps the conversations of `chat`. Returns what takes it away. */
export function offerKeeps(chat: Element, keeps: ChatKeeps): () => void {
    const slot = chat as { [KEEPS]?: ChatKeeps };
    slot[KEEPS] = keeps;
    return () => { if (slot[KEEPS] === keeps) delete slot[KEEPS]; };
}
export const keepsOf = (chat: Element): ChatKeeps | undefined => (chat as { [KEEPS]?: ChatKeeps })[KEEPS];

/** Kept on `window` and not in this module: a widget loaded from a CDN brings its own copy of core. */
const STARTED = Symbol.for('aparte.clients');
export function startedClients(): Set<StartedClient> {
    const page = window as unknown as { [STARTED]?: Set<StartedClient> };
    return (page[STARTED] ??= new Set());
}

/**
 * Elements of another version look for their settings on the chat, then in a page config that is not
 * ours. So whoever answers a chat they draw, a client or an app's own loop, leaves its settings on the
 * chat. Not while a client of theirs answers it: the chat is its.
 */
export function lendConfig(chat: HTMLElement, config: AparteConfig): void {
    const at = chatBoundaryOf(chat) ?? chat;
    if (drawnByAnother() && !configNear(at) && !answersToo(config, at.id)) attachConfig(at, config);
}
/** A client on the page's settings of another version answers the chat `id`, or, with no id, every chat of the page. */
export const answersToo = (config: AparteConfig, id?: string): boolean =>
    [...startedClients()].some((c) => !c.given && c.page && c.config !== config && (c.scope === undefined || c.scope === id));

/**
 * Whether `client` answers the chat `target` is in, `named` being the id it goes by. `target` is
 * `null` when an event says neither where it comes from nor a chat of the page.
 *
 * No `scope`, but a client given its own `config` is still not a page-wide client: it must answer only
 * the chats that resolve THAT config.
 *
 * Otherwise `{ config }` would scope what the client READ and nothing about what it ANSWERED: two
 * config-scoped clients on one page would both run a full agentic turn for every send.
 * `scopeToTargetId` is not the remedy for a framework consumer — the wrappers generate the host id
 * internally and do not expose it.
 *
 * A client on the GLOBAL config is deliberately not narrowed: it answers everything, which is every
 * single-chat app — except a chat whose boundary holds a config another started client answers for. A
 * widget mounted with its own config beside a page's chat would otherwise get two answers, and the
 * page's model would read the visitor's message.
 */
export function answers(client: Pick<StartedClient, 'config' | 'page' | 'scope'>, target: Element | null, named: string | undefined): boolean {
    if (client.scope !== undefined) return client.scope === named;
    const others = [...startedClients()];
    // A chat with a client of its own is answered by that one alone.
    if (named !== undefined && others.some((c) => c.scope === named)) return false;
    const owner = target ? resolveConfig(target) : aparteGlobalConfig;
    if (client.page) return owner === aparteGlobalConfig || !others.some((c) => c.config === owner);
    if (!target || owner === client.config) return true;
    /*
     * Reject a target that belongs to ANOTHER instance: one whose boundary resolves
     * a different, non-global config.
     *
     * Not "the target must resolve OUR config", which is too strict: passing
     * `{ config }` without ever calling `attachConfig` is a legitimate shape —
     * the config as a settings bag for the one chat on the page. A chat with no
     * boundary is unclaimed, so answering it is correct — unless the page has a
     * client of its own that answers it, whose chat it then is.
     */
    return owner === aparteGlobalConfig && !others.some((c) => c.page && (c.scope === undefined || c.scope === named));
}
