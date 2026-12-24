/** A question on the list of what its chat waits for, where a panel, an app's inbox or a script answers it. */
import { WaitAbortError, type AparteWaitingAnswer, type ChatWaits } from '../session/chat-waits.js';
import { uuid } from '../utils/uuid.js';
import { AparteElicitationAbortError, type AparteElicitationRequest, type AparteElicitationResult } from './types.js';

/** `present`: a place to ask that the request brings with it, in place of the chat's own. */
export function askOnList(waits: ChatWaits, request: AparteElicitationRequest, present?: (signal: AbortSignal) => Promise<AparteElicitationResult>): Promise<AparteElicitationResult> {
    const { signal, message, schema, options = [], messageId } = request;
    return waits.open({
        kind: 'question', id: uuid(), origin: 'live',
        get message() { return typeof message === 'function' ? message() : message; },
        schema: schema ?? {
            type: 'enum', allowOther: request.allowOther !== false,
            options: options.map(({ value, label }) => ({ value, label: typeof label === 'function' ? label() : label })),
        },
        ...(messageId ? { messageId } : {}),
    }, {
        signal, request,
        ...(present ? { present: present as (signal: AbortSignal) => Promise<AparteWaitingAnswer> } : {}),
    }).then(
        (answer): AparteElicitationResult => {
            // Only an `accept` is one: a presenter written in JavaScript may say anything else.
            if (answer?.action !== 'accept') return { ...answer, action: 'decline' };
            // An app's own approval, answered from the list by the value of one of its options.
            return { ...answer, action: 'accept', content: request.kind === 'approval' && typeof answer.content === 'string' ? { option: answer.content } : answer.content };
        },
        (error: unknown) => {
            if (!(error instanceof WaitAbortError)) throw error;
            throw new AparteElicitationAbortError(error.reason === 'nobody' ? 'no-presenter' : 'aborted');
        },
    );
}
