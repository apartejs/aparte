import type { AparteSegment, AparteToolCallSegment } from '../types/segments.js';

/**
 * A call no run will end, as it stands from now on: with what its tool gave, when a tool of the page had
 * answered a server's pause, else stopped. One that was at work, or that a person had allowed, may have
 * acted: it says so, or the model is told "stopped before it ran" and does it again.
 */
export function endedCall(call: AparteToolCallSegment): AparteToolCallSegment {
    const { deferred, ...rest } = call;
    if (deferred?.outcome) return { ...rest, ...givenBy(deferred.outcome) };
    const ran = deferred ? deferred.begun : call.approved || (call.status === 'pending' && !call.queued);
    return { ...rest, status: 'aborted', ...(ran ? { mayHaveRun: true as const } : {}) };
}

/** What a tool of the page gave, as a row holds it. */
export const givenBy = ({ content, structuredContent, isError }: { content: string; structuredContent?: unknown; isError?: boolean }): Pick<AparteToolCallSegment, 'status' | 'result' | 'structuredResult'> =>
    ({ status: isError ? 'failed' : 'resolved', result: content, ...(structuredContent !== undefined ? { structuredResult: structuredContent } : {}) });

/**
 * The segment a tool call is drawn in: the one named after it, as a reply written here names it, else the
 * one that holds the call, for a history an app builds with segment ids of its own.
 */
export function rowIdOf(segments: readonly AparteSegment[] | undefined, toolCallId: string): string {
    const named = `tool-${toolCallId}`;
    if (!segments || segments.some((s) => s.id === named)) return named;
    return segments.find((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall?.id === toolCallId)?.id ?? named;
}
