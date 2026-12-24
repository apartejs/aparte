import type { AparteChatSession } from '../types/session.js';
import type { TakeLock } from '../utils/page-lock.js';
import type { ChatSession } from './chat-session.js';
import type { ChatStore } from './chat-store.js';
import type { SessionPorts } from './ports.js';

/** What core itself does with a session, and an app never needs. */
export interface SessionInternals {
    readonly store: ChatStore;
    readonly turn: ChatSession;
    readonly lock: TakeLock | undefined;
    /** A page shows this session, or no longer. `sends`: whether the session goes on sending what waits its turn. Nothing to do for one a page made. */
    sit(page: SessionPorts | null, sends?: () => boolean): void;
    /** Every action waits for `ready` from now on: a conversation on its way would take its place. */
    openingUntil(ready: Promise<unknown>): void;
    /** Run once the session is disposed of, before its reply is cut. */
    onDispose(run: () => void): () => void;
}
/** `Symbol.for`, and a slot: found through a framework's wrapping, and by another copy of core. */
export const INTERNALS: unique symbol = Symbol.for('aparte.sessionInternals') as never;
export const internalsOf = (session: AparteChatSession): SessionInternals =>
    (session as unknown as { [INTERNALS]: SessionInternals })[INTERNALS];
