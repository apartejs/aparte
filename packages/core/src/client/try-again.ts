/**
 * A model call that fails before it says a word, for a reason that passes, is made again: a run of
 * fifty steps meets one such failure sooner or later, and must not lose its work to it. Never one that
 * had begun: what it said, or the tool it called, would be there twice.
 */
import type { AparteStreamEvent } from '../types/chat.js';
import { AparteError, AparteErrorCode } from '../types/errors.js';

const PASSES: ReadonlySet<string> = new Set([
    AparteErrorCode.USAGE_RATE_LIMIT, AparteErrorCode.NET_ERROR, AparteErrorCode.NET_OFFLINE, AparteErrorCode.NET_TIMEOUT,
    AparteErrorCode.PROVIDER_ERROR, AparteErrorCode.PROVIDER_UNAVAILABLE,
]);
/** How many more times, unless the app says otherwise. */
export const DEFAULT_MAX_RETRIES = 2;
/** 1 s, 4 s, then 16 s each time. */
const waitBefore = (attempt: number): number => 1000 * 4 ** Math.min(attempt, 2);

type Reply = AsyncIterable<AparteStreamEvent> | string;

/**
 * The reply once it has said something, or the error it opened on. An iterator written by hand and not a
 * generator, which would hand each event on a turn of the event loop later than it came.
 */
async function opened(reply: Reply): Promise<Reply> {
    if (typeof reply === 'string') return reply;
    const events = reply[Symbol.asyncIterator]();
    const first = await events.next();
    if (!first.done && first.value.type === 'error') {
        await events.return?.(undefined);
        const { message, code } = first.value;
        throw code === undefined ? new Error(message) : Object.assign(new Error(message), { code });
    }
    let held: IteratorResult<AparteStreamEvent> | undefined = first;
    const rest: AsyncIterator<AparteStreamEvent> = {
        next: () => {
            const now = held;
            held = undefined;
            return now ? Promise.resolve(now) : events.next();
        },
        return: (value) => events.return?.(value) ?? Promise.resolve({ done: true, value }),
    };
    return { [Symbol.asyncIterator]: () => rest };
}

const pause = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve) => {
    const over = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', over);
        resolve();
    };
    const timer = setTimeout(over, ms);
    signal.addEventListener('abort', over);
});

/** `ask`, and up to `retries` times more. Stopped while it waits, it asks nothing more. */
export async function tryAgain(ask: () => Promise<Reply>, signal: AbortSignal, retries: number = DEFAULT_MAX_RETRIES): Promise<Reply> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await opened(await ask());
        } catch (error) {
            if (signal.aborted || attempt >= retries || !PASSES.has(AparteError.from(error).code)) throw error;
            await pause(waitBefore(attempt), signal);
            if (signal.aborted) throw error;
        }
    }
}
