/** The agent's calls that a view goes with (`follows`): when each begins to act, and when it is over. */
import type { AparteStreamRunEvent } from '../../client/run-events.js';

/** A call that asks for a yes says so right after it starts: until then it has done nothing. */
export const SETTLE_MS = 60;

const ENDED = new Set(['tool-resolved', 'tool-failed']);
const NEVER = new Set(['tool-rejected', 'tool-aborted']);
const OVER = new Set(['run-done', 'run-aborted', 'run-suspended']);

export interface CallsPort<At> {
    /** Where the agent is as it calls: what `began` is given back, wherever the person has gone since. */
    here(): At;
    /** The kind of view a tool goes with, or `null`. */
    kindOf(tool: string): string | null;
    began(kind: string, call: string, at: At): void;
    ended(call: string): void;
}

export class AgentCalls<At> {
    /** Heard and not over: the kind of each, and whether it has begun. */
    private readonly _calls = new Map<string, { kind: string; reply: string; at: At; begun: boolean; timer?: ReturnType<typeof setTimeout> }>();

    constructor(private readonly _port: CallsPort<At>) {}

    /** Whether a reply has a call under way: its end is heard wherever the chat has gone since. */
    has(reply: string): boolean {
        return [...this._calls.values()].some((call) => call.reply === reply);
    }

    /** Whether an event is worth finding its reply for. Most are its words. */
    heeds(event: AparteStreamRunEvent, reply: string): boolean {
        return event.type === 'tool-start' || this.has(reply);
    }

    /** The reply is over: so is what it had under way. */
    over(reply: string): void {
        for (const [id, call] of [...this._calls]) if (call.reply === reply) this._end(id, false);
    }

    hear(event: AparteStreamRunEvent, reply: string): void {
        if (OVER.has(event.type) && !('agentId' in event && event.agentId)) {
            this.over(reply);
            return;
        }
        // A sub-agent works on its own line: its tools move nothing here.
        if (!('toolCallId' in event) || !event.toolCallId || event.agentId) return;
        const id = event.toolCallId;
        if (event.type === 'tool-start') {
            const kind = this._port.kindOf(event.name);
            if (kind === null || this._calls.has(id)) return;
            this._calls.set(id, { kind, reply, at: this._port.here(), begun: false });
            if (!event.queued) this._soon(id);
            return;
        }
        const call = this._calls.get(id);
        if (!call) return;
        if (event.type === 'tool-awaiting-approval') clearTimeout(call.timer);
        else if (event.type === 'tool-running') this._soon(id);
        else if (event.type === 'tool-approved' || event.type === 'tool-output') this._begin(id);
        else if (ENDED.has(event.type)) this._end(id, true);
        else if (NEVER.has(event.type)) this._end(id, false);
    }

    stop(): void {
        for (const call of this._calls.values()) clearTimeout(call.timer);
        this._calls.clear();
    }

    private _soon(id: string): void {
        const call = this._calls.get(id)!;
        clearTimeout(call.timer);
        call.timer = setTimeout(() => this._begin(id), SETTLE_MS);
    }

    private _begin(id: string): void {
        const call = this._calls.get(id);
        if (!call) return;
        clearTimeout(call.timer);
        if (call.begun) return;
        call.begun = true;
        this._port.began(call.kind, id, call.at);
    }

    /** `ran`: it answered, so it did something, however fast. */
    private _end(id: string, ran: boolean): void {
        if (ran) this._begin(id);
        const call = this._calls.get(id);
        if (!call) return;
        clearTimeout(call.timer);
        this._calls.delete(id);
        if (call.begun) this._port.ended(id);
    }
}
