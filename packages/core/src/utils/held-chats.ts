/**
 * Has this chat left, or was it put aside? Decided here, once, for everything that asks.
 *
 * WHO SAYS IT. A wrapper's host holds its chat from `bind()` to `unbind()`: out of the page meanwhile, the
 * chat is PUT ASIDE (a tab behind `<KeepAlive>`, a view a router detaches); let go of, it has LEFT, at once.
 * In plain HTML nobody holds a chat: out of the page once the gesture is over, or `unbind()` called on its
 * conversations, it has left. A chat moved within one gesture has done neither. React lets go of a chat it
 * does not remove (`<Activity>`): it has left, and is taken back; within one flush (StrictMode), its wrapper
 * never lets go.
 *
 * |                    | put aside                               | left                                       |
 * |--------------------|-----------------------------------------|--------------------------------------------|
 * | the reply          | goes on                                 | is cut now, kept, and marked `'page'`       |
 * | a question open    | is there on return, in its own chat     | ends with no answer; its tool does not run |
 * | what waits its turn| leaves once the reply ends, on return   | goes back to the field, for a chat taken back |
 * | the text typed     | stays in the field                      | stays in the field, for a chat taken back  |
 */
import { chatBoundaryOf } from './chat-boundary.js';

/** A slot, and `Symbol.for`: a widget's copy of core reads the same page. */
const HELD = Symbol.for('aparte.heldChat');
type Slot = { [HELD]?: true };

/** `chat` is held from now on. Returns what lets it go. */
export function holdChat(chat: Element): () => void {
    (chat as Slot)[HELD] = true;
    return () => {
        delete (chat as Slot)[HELD];
        for (const panel of chat.querySelectorAll('aparte-elicitation')) (panel as Element & { _endIfGone?(): void })._endIfGone?.();
    };
}

/** Whether a framework holds the chat `node` is in. */
export const isHeld = (node: Element | null | undefined): boolean => Boolean((chatBoundaryOf(node) as Slot | null)?.[HELD]);
