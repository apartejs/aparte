/**
 * AparteStreamParser
 * 
 * Real-time markdown stream parser for AI/LLM responses.
 * Detects code blocks, thinking blocks, and other patterns during streaming.
 * 
 * Supported patterns:
 * - ```language\ncode\n``` → AparteCodeSegment, in a list or a quote too (`fence.ts`)
 * - Plain text → AparteTextSegment
 * - <think>…</think> or <thinking>…</thinking> → AparteThinkingSegment (configurable)
 */

import type { AparteStreamBlock } from '../types/stream-blocks.js';
import type {
    AparteSegment,
    AparteTextSegment,
    AparteCodeSegment,
    AparteThinkingSegment,
} from '../types/segments.js';
import { uuid } from '../utils/uuid.js';
import {
    endOfCode, fenceFor, indentOf, indexOfFence, isBeforeFence, isFenceAlone, isFenceComing, lineSoFar,
    openFence, outdent, readBlockLine, readOpening, type Fence,
} from './fence.js';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/** One inline thinking-block delimiter pair (open/close tag). */
export interface AparteThinkingDelimiterPair {
    start: string;
    end: string;
}

export interface AparteStreamParserOptions {
    /**
     * Inline thinking-block delimiters — for a model that streams its reasoning
     * *inline in the content* (rather than on a separate reasoning channel).
     * Accepts one pair or several; the parser opens a thinking segment at
     * whichever pair appears first. Default recognizes BOTH common conventions:
     * `<think>…</think>` (DeepSeek-R1, QwQ, most local GGUF reasoning models) and
     * `<thinking>…</thinking>` (Claude-style). Pass your own to override.
     */
    thinkingDelimiters?: AparteThinkingDelimiterPair | AparteThinkingDelimiterPair[];
    /**
     * Tagged blocks to recognise in the prose — `<tag attr="…">…</tag>` — each turned
     * into the segment its grammar builds. The stream adapter passes the blocks
     * registered on the config (`registerStreamBlock`); pass your own when you drive
     * the parser yourself. See {@link AparteStreamBlock}.
     */
    blocks?: AparteStreamBlock[];
    /** Auto-generate segment IDs (default: true) */
    autoGenerateIds?: boolean;
    /** ID prefix for generated segments */
    idPrefix?: string;
}

/** Recognized out of the box so local reasoning models "just work" (no config). */
const DEFAULT_THINKING_DELIMITERS: AparteThinkingDelimiterPair[] = [
    { start: '<think>', end: '</think>' },
    { start: '<thinking>', end: '</thinking>' },
];

export interface AparteParserState {
    /** Current parser mode */
    mode: 'text' | 'code' | 'thinking' | 'block';
    /** Buffer for incomplete patterns */
    buffer: string;
    /** Current code block language */
    codeLanguage?: string;
    /** Close delimiter of the thinking pair currently open (multi-delimiter support) */
    thinkingEnd?: string;
    /** Closing tag of the registered block currently open (`</tag>`). */
    blockEnd?: string;
    /** Accumulated segments */
    segments: AparteSegment[];
    /** Current active segment being built */
    activeSegment: AparteSegment | null;
    /** Counter for generating IDs */
    segmentCounter: number;
}

export interface AparteParserResult {
    /** Parsed segments */
    segments: AparteSegment[];
    /** Remaining buffer (incomplete patterns) */
    remaining: string;
    /** Current parser state */
    state: AparteParserState;
}

// ─────────────────────────────────────────────────────────────────────────────
// AparteStreamParser Class
// ─────────────────────────────────────────────────────────────────────────────

export class AparteStreamParser {
    private _options: Required<Pick<AparteStreamParserOptions, 'autoGenerateIds' | 'idPrefix'>>;
    /** Normalized to an array; the parser matches whichever pair opens first. */
    private _thinkingDelimiters: AparteThinkingDelimiterPair[];
    /** The registered block grammars, in registration order. */
    private _blocks: AparteStreamBlock[];
    private _state: AparteParserState;
    /**
     * A block already BUILT and waiting for its turn to be emitted — a self-closing
     * tag that followed prose, whose text run has to go out first. One segment per
     * step, but `toSegment` is still called exactly once, as `AparteStreamBlock`
     * documents: re-reading the tag on the next step called a consumer's grammar
     * twice for one tag.
     */
    private _pendingSegment: AparteSegment | null = null;
    /** The code block being read: what ends it, and what its lines start with. */
    private _fence: Fence | null = null;
    /** Nothing of the block has been read: its first line has no newline before it. */
    private _firstLine = false;
    /** The line of text being written, for a fence that would open on it (`lineSoFar`). */
    private _line = '';
    /**
     * The indentation of the list item the last block was in. Its text goes on without it: a
     * segment starts at the margin, where a paragraph four spaces in is a block of code.
     */
    private _indent = 0;
    /**
     * Three bare backticks may be the end of a block that is closed already, so they open none:
     * the reply is wrapped in a markdown block, whose fences are dropped, or a block held an
     * example whose own fence ended it. Opened there, a block would take the rest of the reply.
     */
    private _unpaired = false;

    constructor(options: AparteStreamParserOptions = {}) {
        const delims = options.thinkingDelimiters;
        this._thinkingDelimiters = delims
            ? (Array.isArray(delims) ? delims : [delims])
            : DEFAULT_THINKING_DELIMITERS;
        this._blocks = options.blocks ?? [];
        this._options = {
            autoGenerateIds: options.autoGenerateIds ?? true,
            idPrefix: options.idPrefix ?? 'seg'
        };

        this._state = this._createInitialState();
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Public API
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Parse a chunk of streamed content
     * Call this for each chunk received from the LLM
     */
    parse(chunk: string): AparteParserResult {
        this._state.buffer += chunk;

        const completedSegments: AparteSegment[] = [];

        // `_pendingSegment` in the condition: a self-closing tag that ends the buffer
        // leaves the block itself waiting behind the text run it followed, and an
        // empty buffer must not end the chunk before it is emitted.
        while (this._state.buffer.length > 0 || this._pendingSegment) {
            const parsed = this._parseNext();

            if (!parsed) {
                // No complete pattern found, keep buffer for next chunk
                break;
            }

            if (parsed.segment) {
                completedSegments.push(parsed.segment);
            }

            this._state.buffer = parsed.remaining;
        }

        return {
            segments: completedSegments,
            remaining: this._state.buffer,
            state: { ...this._state }
        };
    }

    /**
     * Finalize parsing - flush any remaining content as text
     */
    finalize(): AparteSegment[] {
        const finalSegments: AparteSegment[] = [];
        const rest = this._state.buffer;
        const active = this._state.activeSegment as (AparteSegment & { content: string }) | null;

        // If we have an active segment, complete it
        if (active) {
            // By the mode, not the type: a registered block may build a `code` segment.
            if (this._state.mode === 'code') this._endCode(rest);
            else if (this._state.mode === 'text') this._endText(rest);
            else if ('content' in active) active.content += rest;
            finalSegments.push(this._closed(active));
            this._state.activeSegment = null;
        } else if (rest.trim()) {
            // Remaining buffer becomes text segment
            this._endText(rest);
            finalSegments.push(this._closed(this._state.activeSegment!));
            this._state.activeSegment = null;
        }

        // The reply is over, and so is the mode it ended in. This class is a public
        // export and reusable, and a reply cut off inside a fence, a reasoning block
        // or a registered block used to leave `mode` armed with a closing delimiter
        // that would never come — so the first characters of the NEXT reply were
        // eaten by it, silently. (The built-in client is not the caller that hits it:
        // `createStreamAdapter` builds a fresh parser on every `turn-start`. A
        // consumer keeping one across replies is.) Unconditional: the `.trim()`
        // branch above can leave whitespace in the buffer.
        this._state.mode = 'text';
        this._state.buffer = '';
        this._state.codeLanguage = undefined;
        this._state.thinkingEnd = undefined;
        this._state.blockEnd = undefined;
        this._fence = null;
        this._line = '';
        this._indent = 0;
        this._unpaired = false;

        return finalSegments;
    }

    /**
     * Carry on from a segment already shown, as when a reply cut off is continued: the text that
     * comes next adds to it, under its own id, instead of starting a segment after it. A text
     * segment carries on as text; a code segment as an open block of its language, which the
     * next fence closes. Any other segment is not text to carry on, and the parser starts afresh.
     */
    resume(segment: AparteSegment): void {
        this.reset();
        if (segment.type !== 'text' && segment.type !== 'code') return;
        const content = segment.content ?? '';
        this._state.mode = segment.type;
        if (segment.type === 'code') {
            this._state.codeLanguage = segment.language;
            // The fence the model reads its block back in (`segmentsToWireText`): the one it closes.
            this._fence = openFence('', fenceFor(content));
            this._firstLine = !content || content.endsWith('\n');
        } else {
            this._line = lineSoFar(content.slice(content.lastIndexOf('\n') + 1));
        }
        this._state.activeSegment = { ...segment, isStreaming: true };
    }

    /**
     * Reset parser state
     */
    reset(): void {
        this._state = this._createInitialState();
        this._pendingSegment = null;
        this._fence = null;
        this._line = '';
        this._indent = 0;
        this._unpaired = false;
    }

    /**
     * Get current parser state (for debugging/inspection)
     */
    getState(): Readonly<AparteParserState> {
        return { ...this._state };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Private Parsing Logic
    // ─────────────────────────────────────────────────────────────────────────

    private _parseNext(): { segment: AparteSegment | null; remaining: string } | null {
        if (this._pendingSegment) {
            const segment = this._pendingSegment;
            this._pendingSegment = null;
            return { segment, remaining: this._state.buffer };
        }

        const buffer = this._state.buffer;

        switch (this._state.mode) {
            case 'text':
                return this._parseTextMode(buffer);
            case 'code':
                return this._parseCodeMode(buffer);
            case 'thinking':
                return this._parseThinkingMode(buffer);
            case 'block':
                return this._parseBlockMode(buffer);
            default:
                return null;
        }
    }

    private _parseTextMode(buffer: string): { segment: AparteSegment | null; remaining: string } | null {
        // Check for code block start: ``` or ~~~, what goes with it on its line included
        const codeBlockStart = indexOfFence(buffer, this._line);

        // Check for thinking block start — earliest match across all recognized
        // delimiter pairs (e.g. <think> vs <thinking>).
        let thinkingStart = -1;
        for (const p of this._thinkingDelimiters) {
            const i = buffer.indexOf(p.start);
            if (i !== -1 && (thinkingStart === -1 || i < thinkingStart)) thinkingStart = i;
        }

        // Registered blocks: the earliest whole-tag match wins, like the delimiters.
        // A `<tag` cut at the end of the buffer is not a match yet — the next chunk
        // decides whether it is `<tag>` or `<tagline>` — so it is held back below.
        let blockStart = -1;
        let blockHit: AparteStreamBlock | undefined;
        for (const b of this._blocks) {
            const i = this._indexOfTag(buffer, b.tag);
            if (i !== -1 && (blockStart === -1 || i < blockStart)) { blockStart = i; blockHit = b; }
        }

        // Determine which pattern comes first
        const patterns: { type: 'code' | 'thinking' | 'block'; index: number }[] = [];
        if (codeBlockStart !== -1) patterns.push({ type: 'code', index: codeBlockStart });
        if (thinkingStart !== -1) patterns.push({ type: 'thinking', index: thinkingStart });
        if (blockStart !== -1) patterns.push({ type: 'block', index: blockStart });

        patterns.sort((a, b) => a.index - b.index);

        if (patterns.length === 0) {
            // No special patterns found
            const newline = buffer.lastIndexOf('\n');
            const line = newline === -1 ? this._line + buffer : buffer.slice(newline + 1);
            // Check if buffer might be start of a pattern (keep it for next chunk)
            if (buffer.endsWith('`') || buffer.endsWith('``') || isFenceComing(line) ||
                this._thinkingDelimiters.some(p => this._isPartialMatch(buffer, p.start)) ||
                // `<ta`, and also the whole `<tag` with nothing after it yet.
                this._blocks.some(b => this._isPartialMatch(buffer, '<' + b.tag) || buffer.endsWith('<' + b.tag))) {
                return null; // Keep buffer, wait for more data
            }

            // Indentation and quote marks go with the fence when one comes next, and what is
            // shown cannot be taken back: they wait for the rest of their line. So does a number
            // that may be the next item of a list a block was in (`_fromItem`).
            const waits = isBeforeFence(line) || (this._indent > 0 && /^[ \t]*\d{1,9}[.)]?$/.test(line));
            const held = waits ? Math.min(line.length, buffer.length) : 0;
            if (held === buffer.length) return null;

            // No pattern starting. Just accumulate text in active segment.
            this._addText(buffer.slice(0, buffer.length - held));
            return { segment: null, remaining: buffer.slice(buffer.length - held) };
        }

        const firstPattern = patterns[0]!;

        // If pattern is NOT at index 0, accumulate the text before it
        if (firstPattern.index > 0) {
            this._addText(buffer.slice(0, firstPattern.index));
            // Return nothing yet, let the next loop handle the pattern at index 0
            return { segment: null, remaining: buffer.slice(firstPattern.index) };
        }

        const opening = firstPattern.type === 'code' ? readOpening(buffer, this._line) : null;
        if (firstPattern.type === 'code') {
            // Its line is not complete yet (a tokenizer routinely splits ``` from its language
            // tag): the text before it stays the active segment until it is.
            if (!opening) return null;
            // With no language it waits for what it holds: at the end of a reply, that is nothing.
            if (!opening.info && !buffer.slice(opening.length).trim()) return null;
            if (opening.inline) {
                this._addText(buffer.slice(0, opening.inline));
                return { segment: null, remaining: buffer.slice(opening.inline) };
            }
        }

        // Pattern is at the start index 0. Finish current text segment if any.
        let segmentToEmit: AparteSegment | null = null;
        if (this._state.activeSegment && this._state.activeSegment.type === 'text') {
            // The text is over BECAUSE something else is starting — an end as
            // definite as a closing delimiter.
            segmentToEmit = this._closed(this._state.activeSegment);
            this._state.activeSegment = null;
        }

        // A tag below can fail to start its block because it is not complete yet. When
        // that happens the text segment detached above must go BACK — dropping it loses
        // the prose that preceded the block, and the caller, seeing no segments at all,
        // appends the raw delta to the bubble instead.
        if (opening) {
            this._startCodeBlock(opening);
            return { segment: segmentToEmit, remaining: buffer.slice(opening.length) };
        } else if (firstPattern.type === 'thinking') {
            const res = this._startThinkingBlock(buffer);
            if (!res) {
                if (segmentToEmit) this._state.activeSegment = segmentToEmit;
                return null;
            }
            return { segment: segmentToEmit, remaining: res.remaining };
        } else {
            const res = this._startBlock(buffer, blockHit!);
            if (!res) {
                if (segmentToEmit) this._state.activeSegment = segmentToEmit;
                return null;
            }
            // A self-closing tag is a block with no body, opened and closed in one
            // step. One segment per step: when text preceded it, emit the text now and
            // hold the block — already built — for the next step. The tag itself is
            // consumed here, so the grammar is never asked to build it twice.
            if (res.segment && segmentToEmit) {
                this._pendingSegment = res.segment;
                return { segment: segmentToEmit, remaining: res.remaining };
            }
            return { segment: segmentToEmit ?? res.segment, remaining: res.remaining };
        }
    }

    private _startCodeBlock({ lead, run, info }: { lead: string; run: string; info: string }): void {
        const fence = openFence(this._line + lead, run);
        const afterWords = this._line.endsWith('x');
        this._line = '';
        this._indent = fence.outer;

        // ```markdown / ```md = the model wrapping
        // its whole reply as a "markdown document". Do NOT open a code block :
        //  (1) it would show raw source instead of a formatted reply ;
        //  (2) the inner ```bash / ```json sub-fences make _parseCodeMode close
        //      the outer block at the first one — shredding the reply into
        //      fragments (one stray code block per nested fence).
        // Instead, drop the fence line and keep parsing in `text` mode : the
        // inner fenced blocks then sit at top level and parse as real code
        // segments, and the whole thing renders as one coherent markdown reply.
        // A longer fence, or one of tildes, is written to SHOW the fences it
        // holds, and says where it ends: a code block like any other.
        // The wrapper's own closing fence comes bare, and so goes any bare one after
        // it; after words, three backticks with nothing behind may only be mentioned.
        if (run === '```') {
            if (info === 'markdown' || info === 'md' || (!info && afterWords)) this._unpaired = true;
            if (info === 'markdown' || info === 'md' || (!info && this._unpaired)) return;
        }

        this._state.mode = 'code';
        this._state.codeLanguage = info;
        this._fence = fence;
        this._firstLine = true;
        this._state.activeSegment = this._createCodeSegment(info, '');
        // Open until `_closed` says otherwise, as a registered block is (`_startBlock`).
        // Without it the code renderer read `undefined` as finished and re-ran the full
        // highlight on every token, so its streaming path never ran.
        (this._state.activeSegment as AparteSegment).isStreaming = true;
    }

    /**
     * Read the open block a line at a time. A fence closes on its own line (CommonMark), so the
     * backticks in the middle of one — `const s = "```"` — are code, whatever chunk they arrive
     * in. A newline is held back until its next line has begun: the one before the closing fence
     * is no part of the code.
     */
    private _parseCodeMode(buffer: string): { segment: AparteSegment | null; remaining: string } | null {
        const fence = this._fence!;
        const active = this._state.activeSegment as AparteCodeSegment;

        const newline = buffer.indexOf('\n');
        if (!this._firstLine && newline !== 0) {
            // The rest of a line already begun is code.
            const end = newline === -1 ? endOfCode(buffer, fence) : newline;
            if (end === 0) return null;
            active.content += buffer.slice(0, end);
            return { segment: null, remaining: buffer.slice(end) };
        }

        const from = this._firstLine ? 0 : 1;
        const lineEnd = buffer.indexOf('\n', from);
        const line = lineEnd === -1 ? buffer.slice(from) : buffer.slice(from, lineEnd);
        const read = readBlockLine(line, fence, lineEnd !== -1);
        if (!read) return null;

        if ('code' in read) {
            if (read.opens) this._unpaired = true;
            const held = lineEnd === -1 ? read.code.length - endOfCode(read.code, fence) : 0;
            active.content += (this._firstLine ? '' : '\n') + read.code.slice(0, read.code.length - held);
            this._firstLine = false;
            return { segment: null, remaining: buffer.slice(from + line.length - held) };
        }

        // Found closing: the newline after it goes with it.
        this._state.mode = 'text';
        this._state.activeSegment = null;
        this._fence = null;
        const after = buffer.slice(from + read.after);
        return { segment: this._closed(active), remaining: after.startsWith('\n') ? after.slice(1) : after };
    }

    /** The reply ends inside a code block: `rest` is the end of the code, or its closing fence. */
    private _endCode(rest: string): void {
        const fence = this._fence!;
        const active = this._state.activeSegment as AparteCodeSegment;
        if (!this._firstLine && !rest.startsWith('\n')) {
            // A fence on the last line of code, with no newline between: `endOfCode` held it back.
            if (rest.trimEnd().length < fence.run.length) active.content += rest;
            return;
        }
        const read = readBlockLine(rest.slice(this._firstLine ? 0 : 1), fence, true)!;
        if ('code' in read) active.content += (this._firstLine ? '' : '\n') + read.code;
    }

    /**
     * The reply ends in text. An unwrapped ```markdown block leaves its closing fence there: a
     * dangling one is dropped, so it never renders as a stray empty code block at the very end.
     */
    private _endText(rest: string): void {
        if (!isFenceAlone(rest)) { this._addText(rest); return; }
        const active = this._state.activeSegment as AparteTextSegment | null;
        if (active) active.content = active.content.replace(/\n$/, '');
        else this._addText('');
    }

    /** Add `raw` to the text being written, in a new segment when there is none. */
    private _addText(raw: string): void {
        const active = this._state.activeSegment;
        const text = this._indent > 0 ? this._fromItem(raw) : raw;
        const newline = raw.lastIndexOf('\n');
        this._line = lineSoFar(newline === -1 ? this._line + raw : raw.slice(newline + 1));
        if (active?.type === 'text') (active as AparteTextSegment).content += text;
        else this._state.activeSegment = this._createTextSegment(text);
    }

    /**
     * Text that follows a block in a list item, without the item's indentation. A line further
     * left is out of the item, and the text goes on at that line's depth. When it is the next
     * numbered item it takes a blank line before it: at the margin, a paragraph runs on into any
     * number but 1 (CommonMark).
     */
    private _fromItem(raw: string): string {
        const active = this._state.activeSegment;
        const before = active?.type === 'text' ? (active as AparteTextSegment).content.slice(-80) : '';
        let text = '';
        raw.split('\n').forEach((line, i) => {
            if (i > 0) text += '\n';
            if (i === 0 && this._line) { text += line; return; }   // the rest of a line already begun
            if (line.trim()) {
                const indent = indentOf(line);
                const next = indent < this._indent && /^[ \t]*\d{1,9}[.)][ \t]/.test(line);
                if (next && /\S[ \t\r]*\n$/.test((before + text).slice(-80))) text += '\n';
                this._indent = Math.min(this._indent, indent);
            }
            text += outdent(line, this._indent);
        });
        return text;
    }

    private _startThinkingBlock(buffer: string): { segment: AparteSegment | null; remaining: string } | null {
        const pair = this._thinkingDelimiters.find(p => buffer.startsWith(p.start));
        if (!pair) {
            return null;
        }

        this._state.mode = 'thinking';
        this._line = '';
        // Remember which pair opened so the matching close delimiter is used.
        this._state.thinkingEnd = pair.end;
        this._state.activeSegment = this._createThinkingSegment('');

        return { segment: null, remaining: buffer.slice(pair.start.length) };
    }

    private _parseThinkingMode(buffer: string): { segment: AparteSegment | null; remaining: string } | null {
        const endDelim = this._state.thinkingEnd ?? this._thinkingDelimiters[0]!.end;
        const closeIndex = buffer.indexOf(endDelim);

        if (closeIndex === -1) {
            // Check for partial match at end
            if (this._isPartialMatch(buffer, endDelim)) {
                // Keep potential match in buffer
                const partialLength = this._getPartialMatchLength(buffer, endDelim);
                const safeContent = buffer.slice(0, buffer.length - partialLength);
                if (safeContent && this._state.activeSegment && 'content' in this._state.activeSegment) {
                    (this._state.activeSegment as { content: string }).content += safeContent;
                }
                // Whole buffer is a partial delimiter (nothing safe to emit yet):
                // return null so parse() keeps the buffer for the next chunk —
                // otherwise remaining === buffer spins parse()'s while-loop forever.
                return safeContent
                    ? { segment: null, remaining: buffer.slice(-partialLength) }
                    : null;
            }

            // No close, accumulate
            if (buffer.length > endDelim.length) {
                const safeContent = buffer.slice(0, -endDelim.length);
                if (this._state.activeSegment && 'content' in this._state.activeSegment) {
                    (this._state.activeSegment as { content: string }).content += safeContent;
                }
                return { segment: null, remaining: buffer.slice(-endDelim.length) };
            }
            return null;
        }

        // Found closing
        const thinkingContent = buffer.slice(0, closeIndex);
        if (this._state.activeSegment && 'content' in this._state.activeSegment) {
            (this._state.activeSegment as { content: string }).content += thinkingContent;
        }

        const segment = this._closed(this._state.activeSegment);
        this._state.mode = 'text';
        this._state.activeSegment = null;
        this._state.thinkingEnd = undefined;

        return { segment, remaining: buffer.slice(closeIndex + endDelim.length) };
    }

    // ─── registered blocks ──────────────────────────────────────────────────

    /**
     * Where `<tag` opens a block in `buffer`, or -1. A hit needs the name to END
     * there: `<artifacts>` is not `<artifact>`, so the character after the name must
     * be whitespace, `/` or `>`. A `<tag` sitting at the very end of the buffer is
     * undecidable and reported as -1 — the partial-match hold in `_parseTextMode`
     * keeps it for the next chunk.
     */
    private _indexOfTag(buffer: string, tag: string): number {
        const open = '<' + tag;
        let from = 0;
        for (;;) {
            const i = buffer.indexOf(open, from);
            if (i === -1) return -1;
            const next = buffer[i + open.length];
            if (next === undefined) return -1;
            if (next === '>' || next === '/' || /\s/.test(next)) return i;
            from = i + 1;
        }
    }

    /**
     * Where the opening `<tag …>` ends, or -1 while it is still incomplete.
     *
     * The first `>` is not the answer: `<note title="v1 -> v2">` carries one inside
     * a quoted value, and cutting there loses every attribute AND leaks the rest of
     * the tag into the body as raw markup. A quote only OPENS after an `=`, so a
     * stray `"` written in an attribute-less tag cannot hold the buffer open.
     *
     * A quote the model never closes must not hold it open either. `-1` means
     * "wait", and waiting on a value that runs to the end of the reply freezes the
     * stream: nothing is emitted until `finalize()` flushes the whole tail as raw
     * text. These tag conventions are single-line, so a newline reached inside an
     * open value says the quote was a typo — and the tag is then read the way it
     * has always been read, at its first `>`.
     */
    private _tagEnd(buffer: string, tag: string): number {
        let quote: string | null = null;
        let afterEquals = false;
        let firstGt = -1;
        for (let i = 1 + tag.length; i < buffer.length; i++) {
            const c = buffer[i]!;
            if (c === '>' && firstGt === -1) firstGt = i;
            if (quote) {
                if (c === quote) quote = null;
                else if (c === '\n') return firstGt;
                continue;
            }
            if (c === '>') return i;
            if (c === '=') { afterEquals = true; continue; }
            if (afterEquals && (c === '"' || c === "'")) { quote = c; afterEquals = false; continue; }
            if (!/\s/.test(c)) afterEquals = false;
        }
        return -1;
    }

    /**
     * Open a registered block. The buffer starts with `<tag`; the whole opening tag
     * must be present (its `>`) or we wait. Attributes are read as written —
     * `a="x"`, `a='x'`, `a=x` — and a self-closing `<tag …/>` is a block with no
     * body, returned closed at once.
     */
    private _startBlock(buffer: string, block: AparteStreamBlock): { segment: AparteSegment | null; remaining: string } | null {
        const tagEnd = this._tagEnd(buffer, block.tag);
        if (tagEnd === -1) return null;
        const inner = buffer.slice(1 + block.tag.length, tagEnd);
        const selfClosing = inner.trimEnd().endsWith('/');
        const attrSource = selfClosing ? inner.trimEnd().slice(0, -1) : inner;

        const attrs: Record<string, string> = Object.create(null);
        for (const m of attrSource.matchAll(/([A-Za-z_][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
            attrs[m[1]!] = m[2] ?? m[3] ?? m[4] ?? '';
        }

        // A grammar may build a type of its own — the union is closed, the registry is
        // not, which is the documented `registerSegmentRenderer({ type: 'chart' })` case.
        const segment = block.toSegment({ attrs, id: this._options.autoGenerateIds ? this._generateId() : '' }) as unknown as AparteSegment & { content: string };
        segment.content = '';
        this._line = '';
        const remaining = buffer.slice(tagEnd + 1);
        if (selfClosing) return { segment: this._closed(segment), remaining };

        segment.isStreaming = true;
        this._state.mode = 'block';
        this._state.blockEnd = `</${block.tag}>`;
        this._state.activeSegment = segment;
        return { segment: null, remaining };
    }

    /**
     * Stream the body of the open block until its closing tag — the same
     * partial-delimiter handling the thinking mode uses, so a closing
     * tag split across two chunks is never emitted as content.
     */
    private _parseBlockMode(buffer: string): { segment: AparteSegment | null; remaining: string } | null {
        const endDelim = this._state.blockEnd!;
        const closeIndex = buffer.indexOf(endDelim);
        const active = this._state.activeSegment as (AparteSegment & { content: string }) | null;

        if (closeIndex === -1) {
            if (this._isPartialMatch(buffer, endDelim)) {
                const partialLength = this._getPartialMatchLength(buffer, endDelim);
                const safeContent = buffer.slice(0, buffer.length - partialLength);
                if (safeContent && active) active.content += safeContent;
                return safeContent
                    ? { segment: null, remaining: buffer.slice(-partialLength) }
                    : null;
            }
            if (buffer.length > endDelim.length) {
                const safeContent = buffer.slice(0, -endDelim.length);
                if (active) active.content += safeContent;
                return { segment: null, remaining: buffer.slice(-endDelim.length) };
            }
            return null;
        }

        if (active) active.content += buffer.slice(0, closeIndex);
        const segment = this._closed(this._state.activeSegment);
        this._state.mode = 'text';
        this._state.activeSegment = null;
        this._state.blockEnd = undefined;
        return { segment, remaining: buffer.slice(closeIndex + endDelim.length) };
    }

    private _createInitialState(): AparteParserState {
        return {
            mode: 'text',
            buffer: '',
            segments: [],
            activeSegment: null,
            segmentCounter: 0
        };
    }

    private _generateId(): string {
        ++this._state.segmentCounter;
        return `${this._options.idPrefix}-${uuid()}`;
    }

    /**
     * Mark a segment the parser has just CLOSED.
     *
     * The end of a delimited segment is not a guess: the closing token IS the end.
     * `</think>`, a closing fence, `</artifact>` — and, for a text run, the opening
     * of whatever comes next. The parser computes that moment at six sites and used
     * to drop it, emitting the finished segment with no flag saying so.
     *
     * What that cost: nothing downstream could tell a finished reasoning block from
     * one still streaming, so the only remaining signal was the END OF THE TURN. A
     * reader watched "Thinking" for as long as the answer took to stream — twenty
     * seconds after the model had stopped thinking — and the Markdown flush and the
     * highlight-on-settle waited exactly as long. Two workarounds were written
     * before this one: close at the end of the message (wrong value), and close when
     * the next segment opens (right value, wrong moment, and no help for a reply
     * that is reasoning and nothing else).
     *
     * Both agent loops share this parser, so saying it here says it once.
     *
     * Not every end is in band, and the exceptions are honest: a text run that ends
     * only because the STREAM ended has no delimiter — `finalize()` is its truth —
     * and a `tool_call` never passes through here at all, since its end is its
     * `status`.
     */
    private _closed<T extends AparteSegment | null>(segment: T): T {
        if (segment) (segment as AparteSegment).isStreaming = false;
        return segment;
    }

    private _createTextSegment(content: string): AparteTextSegment {
        return {
            id: this._options.autoGenerateIds ? this._generateId() : '',
            type: 'text',
            content: content
        };
    }

    private _createCodeSegment(language: string, content: string): AparteCodeSegment {
        return {
            id: this._options.autoGenerateIds ? this._generateId() : '',
            type: 'code',
            language,
            content
        };
    }

    private _createThinkingSegment(content: string): AparteThinkingSegment {
        return {
            id: this._options.autoGenerateIds ? this._generateId() : '',
            type: 'thinking',
            content
        };
    }

    private _isPartialMatch(buffer: string, pattern: string): boolean {
        for (let i = 1; i < pattern.length; i++) {
            if (buffer.endsWith(pattern.slice(0, i))) {
                return true;
            }
        }
        return false;
    }

    private _getPartialMatchLength(buffer: string, pattern: string): number {
        for (let i = pattern.length - 1; i >= 1; i--) {
            if (buffer.endsWith(pattern.slice(0, i))) {
                return i;
            }
        }
        return 0;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Convenience Functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a complete markdown string into segments
 * Use this for non-streaming scenarios
 */
export function parseMarkdownToSegments(
    content: string,
    options?: AparteStreamParserOptions
): AparteSegment[] {
    const parser = new AparteStreamParser(options);
    const result = parser.parse(content);
    const finalSegments = parser.finalize();
    return [...result.segments, ...finalSegments];
}
