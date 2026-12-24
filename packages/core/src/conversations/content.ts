/** A message as CONTENT: what a chat holds, a view hands back or a store gives back, compared for what somebody wrote. */
import type { AparteMessage } from '../types/models.js';
import { APARTE_DERIVED_SEGMENTS } from '../types/models.js';
import type { AparteToolCallSegment } from '../types/segments.js';
import { adoptMessageSegments } from '../utils/segments.js';

/**
 * A message as the store would see it: without the `segments` a viewport derived from
 * its markdown on display (marked with the non-enumerable `APARTE_DERIVED_SEGMENTS`).
 * Comparing with them would count every opened conversation as changed, re-save it on
 * leave and float it to the top of the list.
 */
export function withoutDerived(message: AparteMessage): AparteMessage {
    if (!(message as unknown as Record<symbol, unknown>)[APARTE_DERIVED_SEGMENTS]) return message;
    const { segments: _derived, ...rest } = message;
    return rest;
}

/**
 * A value as one string whatever order its keys were written in: the viewport hands back
 * the messages it was given rebuilt, so the same content can arrive with its keys moved.
 */
export function stableStringify(value: unknown): string {
    return JSON.stringify(value, (_key, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
        : v));
}

/** The same value, once written. Its keys are in one order nearly always: the second look is for the rest. */
function same(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    try {
        return JSON.stringify(a) === JSON.stringify(b) || stableStringify(a) === stableStringify(b);
    } catch {
        return false; // unserialisable: taken as changed, as a save has always done
    }
}

/** The fields that are not as `before` had them; every one `now` has when there was no `before`. */
export function changedFields<T extends object>(before: T | undefined, now: T): (keyof T)[] {
    if (before === now) return [];
    return (Object.keys({ ...before, ...now }) as (keyof T)[]).filter((key) => !same(before?.[key], now[key]));
}

const lasting = (url: string | undefined): string | undefined => (url?.startsWith('blob:') ? undefined : url || undefined);
/** A message's attachments without what only this page holds: the file, and a `blob:` URL, which dies with it. */
const attachmentsOf = (m: AparteMessage): unknown => m.attachments?.map(({ blob: _file, url, thumbnailUrl, ...rest }) =>
    ({ ...rest, url: lasting(url), thumbnailUrl: lasting(thumbnailUrl) }));

const callsOf = (m: AparteMessage): AparteToolCallSegment[] => (m.segments ?? []).filter((s): s is AparteToolCallSegment => s.type === 'tool_call');
const isOpen = (c: AparteToolCallSegment): boolean => c.status === 'awaiting-approval' || c.status === 'pending';

/**
 * Whether a message's segments are as `before` had them: through the stamps a load adds, and
 * whatever call the load closed because nobody here could answer it. Written, that close would
 * take the question away from the page that can. Any other move of a call is a change.
 */
function sameSegments(before: AparteMessage, now: AparteMessage): boolean {
    return same(adoptMessageSegments(before).segments, adoptMessageSegments(now).segments) && sameCalls(before, now);
}

/** Of two messages a load reads alike: whether their calls stand where they stood. */
function sameCalls(before: AparteMessage, now: AparteMessage): boolean {
    const was = callsOf(before);
    return callsOf(now).every((call, i) => {
        const old = was[i];
        return !old || (call.status === old.status && Boolean(call.queued) === Boolean(old.queued))
            || (call.status === 'aborted' && call.abortCause === undefined && isOpen(old));
    });
}
/** Whether a call moved, in messages a load reads alike: from its turn to its question, from its question to its run. */
export function callsMoved(before: readonly AparteMessage[], now: readonly AparteMessage[]): boolean {
    const was = new Map(before.map((m) => [m.id, m]));
    return now.some((m) => { const old = was.get(m.id); return old !== undefined && !sameCalls(old, m); });
}

/** {@link changedFields} for a message, read as a load reads it. */
export function changedInMessage(before: AparteMessage | undefined, now: AparteMessage): (keyof AparteMessage)[] {
    const was = before && withoutDerived(before), is = withoutDerived(now);
    return changedFields(was, is).filter((key) => !was
        || (key === 'segments' ? !sameSegments(was, is) : key !== 'attachments' || !same(attachmentsOf(was), attachmentsOf(is))));
}
