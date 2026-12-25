/** The chats that keep a conversation in each manager: a controller of the page, or a session linked to it. */
import type { AparteConversationManager } from './conversation-manager.js';

/** A chat of the page, as the others on the same manager know it. */
export type ChatOn = object & {
    /** Another one goes, with something under way in `id`: this one, if it shows that conversation, goes on with it. */
    takesUp?(id: string): void;
};
const chats = new WeakMap<AparteConversationManager, Set<ChatOn>>();

export function enrol(manager: AparteConversationManager | null, chat: ChatOn, on: boolean): void {
    if (!manager) return;
    const set = chats.get(manager) ?? new Set<ChatOn>();
    chats.set(manager, set);
    if (on) set.add(chat); else set.delete(chat);
}
/** Every one of them. */
export const chatsOn = (manager: AparteConversationManager): ChatOn[] => [...chats.get(manager) ?? []];
/** Whether `chat` is the only one: the manager's one `activeId` is then about it. */
export function aloneOn(manager: AparteConversationManager, chat: ChatOn): boolean {
    const set = chats.get(manager);
    return set?.size === 1 && set.has(chat);
}
