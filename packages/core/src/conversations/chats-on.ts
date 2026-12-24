/** The chats that keep a conversation in each manager: a controller of the page, or a session linked to it. */
import type { AparteConversationManager } from './conversation-manager.js';

const chats = new WeakMap<AparteConversationManager, Set<object>>();

export function enrol(manager: AparteConversationManager | null, chat: object, on: boolean): void {
    if (!manager) return;
    const set = chats.get(manager) ?? new Set<object>();
    chats.set(manager, set);
    if (on) set.add(chat); else set.delete(chat);
}
/** Every one of them. */
export const chatsOn = (manager: AparteConversationManager): object[] => [...chats.get(manager) ?? []];
/** Whether `chat` is the only one: the manager's one `activeId` is then about it. */
export function aloneOn(manager: AparteConversationManager, chat: object): boolean {
    const set = chats.get(manager);
    return set?.size === 1 && set.has(chat);
}
