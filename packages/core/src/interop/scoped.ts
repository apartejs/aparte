// In a file of its own because the message types extend it, and the file that stamps it climbs the DOM.
/** What `dispatchChatEvent()` adds to a detail: the chat it came from, when there is one to name. */
export interface AparteChatScoped {
    /** The id of the chat the event came from (`chatIdOf()` its sender); absent on a page whose chat has no id. */
    targetId?: string;
}
