import type { AparteSegment, AparteToolCallSegment } from '../types/segments.js';

/**
 * The segment a tool call is drawn in: the one named after it, as a reply written here names it, else the
 * one that holds the call, for a history an app builds with segment ids of its own.
 */
export function rowIdOf(segments: readonly AparteSegment[] | undefined, toolCallId: string): string {
    const named = `tool-${toolCallId}`;
    if (!segments || segments.some((s) => s.id === named)) return named;
    return segments.find((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall?.id === toolCallId)?.id ?? named;
}
