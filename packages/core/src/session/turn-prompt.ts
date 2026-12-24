/**
 * What a turn sends: the system messages, the history in the wire's shape, the files read into
 * parts. It reads a config and a list of messages, and knows neither a page nor a chat.
 */
import type { AparteLogicConfig } from '../config/logic-config.js';
import { historyFromCheckpoint } from '../context/checkpoint.js';
import { toolsForCurrentModel } from '../context/measure.js';
import { isInFlight, mergeAdjacentMessages, summaryMessage, userContent, wireMessages } from '../client/wire-history.js';
import type { AparteChatMessage, AparteContentPart, AparteRequestMeta } from '../types/chat.js';
import type { AparteAttachment, AparteMessage, AparteMessageToken } from '../types/models.js';
import type { AparteTool } from '../types/tools.js';
import type { SessionOptions } from './options.js';
import type { SessionPorts } from './ports.js';

/**
 * Files {@link TurnPrompt.parts} has already announced — warn once per name, the idiom the
 * stream loop uses for an event it cannot map. Repeating it on every send is how a
 * warning gets muted, and the developer only needs to hear it once per attachment.
 */
const warnedUninlinedFiles = new Set<string>();

/** Attachments a retry or an edit could not read back — warned once per name, as above. */
const warnedUnreadAttachments = new Set<string>();

/** A message as a retry or an edit sends it again ({@link TurnPrompt.resend}). */
export interface Resent {
    /** Every file read back from the message's attachments. */
    files: File[];
    /** Those inlined, as a send inlines them; absent when none is. */
    parts?: AparteContentPart[];
    /** The parts by the message's id, for `wireMessages`. */
    byId?: ReadonlyMap<string, readonly AparteContentPart[]>;
}

export class TurnPrompt {
    constructor(
        private readonly _config: AparteLogicConfig,
        private readonly _options: Pick<SessionOptions, 'history' | 'rawFileInject' | 'fileInjectFilter'>,
        private readonly _ports: Pick<SessionPorts, 'files' | 'warn'>,
    ) {}

    /**
     * The registered tools, unless the current model says it cannot call one — the gate
     * lives in `toolsForCurrentModel` (with its reasoning), where the context measure reads
     * the same rule, so send / retry / edit and the gauge cannot drift.
     */
    tools(): AparteTool[] {
        return toolsForCurrentModel(this._config);
    }

    /**
     * The system messages a turn opens with: the app's own template, then the registered
     * tools' `systemPrompt`s.
     *
     * One helper for the three turn entry points (send, retry, edit), so the tool half
     * cannot be added to two of them and forgotten in the third — the same shape as the
     * asymmetry a single opening for every user action exists to prevent.
     */
    systemMessages(): AparteChatMessage[] {
        const messages: AparteChatMessage[] = [];
        const appPrompt = this._config.resolveSystemPrompt();
        if (appPrompt) messages.push({ role: 'system', content: appPrompt });
        // Only the instructions of the tools this model is sent: see resolveToolSystemPrompts.
        const toolPrompts = this._config.resolveToolSystemPrompts(this.tools());
        if (toolPrompts) messages.push({ role: 'system', content: toolPrompts });
        return messages;
    }

    /**
     * Everything a send says to the model: the system prompts, the history of `path`, the message.
     */
    build(text: string, path: AparteMessage[], parts?: AparteContentPart[], sentId?: string): AparteChatMessage[] {
        // 1. The app's system prompt, then the tools' own — see `systemMessages`.
        const messages: AparteChatMessage[] = this.systemMessages();

        const historyOption = this._options.history ?? 'viewport';

        if (historyOption === 'viewport') {
            messages.push(...this._history(path, sentId));
        } else if (typeof historyOption === 'function') {
            messages.push(...historyOption(path));
        }

        messages.push({ role: 'user', content: userContent(text, parts) });
        // Applied once, to the final array: the history may end on a user turn (a failed
        // one, a compaction summary) that the new message now sits right after.
        return mergeAdjacentMessages(messages);
    }

    private _history(path: AparteMessage[], sentId?: string): AparteChatMessage[] {
        // The checkpoint is read on the FULL path, before the cutoff below: it may sit on
        // the very message being sent (a turn retried after an overflow), and the cutoff
        // would otherwise have cut it away with that message.
        const { summary, messages } = historyFromCheckpoint(path);
        // The message being sent: `build` adds it itself, with its files, so the
        // history stops right before it or it would go twice. Found by its id — an app may
        // have appended messages after this turn's pending reply (an advisor's reply,
        // another participant's) before the request was built, and those belong to the
        // next turn's history, not before this question. Without an id, the old reading:
        // the last message not in flight. Only that one is cut. A message whose turn failed
        // before it stays: it goes with this one, or is left out, by the rule every request
        // follows (`withoutAbandonedTurns`).
        const sentAt = sentId === undefined ? -1 : messages.findIndex((m) => m.id === sentId);
        let cutoff = messages.length;
        if (sentAt !== -1) {
            cutoff = sentAt;
        } else {
            while (cutoff > 0 && isInFlight(messages[cutoff - 1]!)) cutoff--;
            if (cutoff > 0 && messages[cutoff - 1]!.role === 'user') cutoff--;
        }

        // The cutoff is this path's own concern; what each message contributes to the
        // wire is shared with retry and edit — see `wireMessages`.
        return [...this._summary(summary), ...wireMessages(messages.slice(0, cutoff))];
    }

    /**
     * Convert AparteMessage[] to AparteChatMessage[] for re-submission (retry, edit).
     *
     * The SLICE is each caller's own business — retry cuts before the reply it is
     * regenerating, edit cuts after the message being reworded, send cuts at the last
     * answered turn. What a message CONTRIBUTES to the wire is not: send, retry and
     * edit must not disagree about it. A failed turn and a turn stopped before its
     * first token are filtered out rather than sent as
     * `{ role: 'assistant', content: '' }` — a claim the assistant said nothing, which
     * some providers reject outright and the rest read as an empty reply worth
     * imitating.
     */
    again(
        messages: AparteMessage[],
        resent?: ReadonlyMap<string, readonly AparteContentPart[]>,
        /** The replies that failed, when it is asked again: what they were refused for is not sent again whole. */
        failed?: readonly AparteMessage[],
    ): AparteChatMessage[] {
        const { summary, messages: kept } = historyFromCheckpoint(messages);
        return [...this._summary(summary), ...wireMessages(kept, resent, failed)];
    }

    /**
     * A message as a retry or an edit sends it again: its files read back from its
     * attachments, then inlined as a send inlines them (`rawFileInject`,
     * `fileInjectFilter`). `files` is every file read back, as a send hands its runner
     * every file picked.
     */
    async resend(message: AparteMessage | undefined): Promise<Resent> {
        const files = await this._filesOf(message);
        const inject = this.inlined(files);
        const parts = inject.length > 0 ? await this.parts(inject) : [];
        if (!message || parts.length === 0) return { files };
        return { files, parts, byId: new Map([[message.id, parts]]) };
    }

    /**
     * The files a message was sent with, as files again (`SessionFiles.reopen`). A file that
     * cannot be read back is left out, and the console says so once per name.
     */
    private async _filesOf(message: AparteMessage | undefined): Promise<File[]> {
        const read = async (attachment: AparteAttachment): Promise<File | undefined> => {
            const { name } = attachment;
            const file = await this._ports.files.reopen(attachment);
            if (file) return file;
            if (!warnedUnreadAttachments.has(name)) {
                warnedUnreadAttachments.add(name);
                this._ports.warn(
                    `[aparte] ${name} is not sent again with this retry or edit: the message keeps neither `
                    + 'its file (`blob`) nor a blob: or data: address to read it from.',
                );
            }
            return undefined;
        };
        const files = await Promise.all((message?.attachments ?? []).map(read));
        return files.filter((file): file is File => file !== undefined);
    }

    /**
     * What the send of a reloaded turn put before its reply, rebuilt the way
     * `build` builds it: the system prompts, the history `options.history`
     * asks for — given the transcript before the reply, where the send also saw the
     * reply's empty shell; handing over the paused reply would send it twice — and the
     * message that asked, with the files `resent` read back for it.
     */
    resumed(all: AparteMessage[], replyIndex: number, resent?: ReadonlyMap<string, readonly AparteContentPart[]>): AparteChatMessage[] {
        const before = all.slice(0, replyIndex);
        const askedAt = before.map((m) => m.role).lastIndexOf('user');
        const historyOption = this._options.history ?? 'viewport';
        const history = historyOption === 'viewport' ? this._history(before)
            : typeof historyOption === 'function' ? historyOption(before)
                : [];
        return mergeAdjacentMessages([
            ...this.systemMessages(), ...history,
            ...(askedAt >= 0 ? wireMessages([before[askedAt]!], resent) : []),
        ]);
    }

    /**
     * What the model reads in place of everything before a checkpoint: the summary, as a
     * `user` message under the same preamble a legacy compaction message gets, so it is
     * context and not something the person said. It may sit right before a user turn;
     * `mergeAdjacentMessages` joins the two where the history is assembled.
     */
    private _summary(summary: string | undefined): AparteChatMessage[] {
        return summary === undefined ? [] : [summaryMessage(summary)];
    }

    /** A message's tokens and metadata as a turn's `_meta`: a send and its retry say the same. */
    meta(asked: { tokens?: AparteMessageToken[]; metadata?: Record<string, unknown>; meta?: Record<string, unknown> } | undefined): { meta?: AparteRequestMeta } {
        const meta = { ...(asked?.metadata ?? asked?.meta), ...(asked?.tokens?.length ? { tokens: asked.tokens } : {}) };
        return Object.keys(meta).length > 0 ? { meta } : {};
    }

    /**
     * Which of the send's pending files get inlined into the request: the
     * `rawFileInject` mode first —
     *   'none'        → nothing inline (RAG handles all file types),
     *   'images-only' → images inline, text/docs to the app layer,
     *   'all' (default) → images + text files inline —
     * then the optional per-file `fileInjectFilter` veto.
     */
    inlined(rawFiles: File[]): File[] {
        const byMode =
            this._options.rawFileInject === 'none' ? [] :
            this._options.rawFileInject === 'images-only' ? rawFiles.filter(f => f.type.startsWith('image/')) :
            rawFiles;
        const filter = this._options.fileInjectFilter;
        return filter ? byMode.filter(f => filter(f)) : byMode;
    }

    /**
     * Convert an array of File objects to AparteContentPart[].
     * - Images → AparteImagePart (base64 data URL)
     * - Text files (txt, md, json, csv, xml, html, css, js, ts, …) → AparteTextPart
     *   injected as a fenced block so all models (including local) can read them.
     * - Other binary files → no content part, and a one-time warning naming the
     *   file (see the branch below for why it is not silent).
     */
    async parts(files: File[]): Promise<AparteContentPart[]> {
        const TEXT_TYPES = /^(text\/|application\/(json|xml|javascript|typescript|x-yaml|yaml|toml|csv|markdown))/i;
        const TEXT_EXTENSIONS = /\.(txt|md|markdown|json|jsonl|csv|tsv|xml|html|htm|css|js|mjs|cjs|ts|tsx|jsx|py|rb|java|c|cpp|h|go|rs|php|sh|bash|zsh|fish|yaml|yml|toml|ini|env|log|svg|graphql|gql)$/i;

        const parts: (AparteContentPart | null)[] = await Promise.all(
            files.map(async (file): Promise<AparteContentPart | null> => {
                if (file.type.startsWith('image/')) {
                    return { type: 'image', image: await this._ports.files.dataUrl(file), mimeType: file.type };
                }

                if (TEXT_TYPES.test(file.type) || TEXT_EXTENSIONS.test(file.name)) {
                    const content = await this._ports.files.text(file);
                    const ext = file.name.split('.').pop() ?? '';
                    return { type: 'text', text: `\`\`\`${ext}\n// File: ${file.name}\n${content}\n\`\`\`` };
                }

                // Everything else — a PDF, a spreadsheet, an archive. The chip stays on
                // screen, so silence here reads as the model ignoring the attachment
                // rather than as aparté never having sent it.
                if (!warnedUninlinedFiles.has(file.name)) {
                    warnedUninlinedFiles.add(file.name);
                    this._ports.warn(
                        `[aparte] ${file.name} (${file.type || 'unknown type'}) is attached to the message but is `
                        + 'not sent to the model: aparté inlines images and text files only. Handle it in your app '
                        + '(RAG, an upload) — the chip stays visible either way.',
                    );
                }
                return null;
            })
        );

        return parts.filter((p): p is AparteContentPart => p !== null);
    }
}
