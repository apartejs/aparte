/**
 * What a chat's session asks of the page: {@link SessionPorts}, answered by the element the chat is
 * in, the config it resolves, the panel at its composer and the browser that reads its files.
 */
import type { AparteConfig, AparteRunEventContext } from '../config/aparte-config.js';
import { aparteGlobalConfig } from '../config/aparte-config.js';
import { resolveConfig } from '../config/config-context.js';
import { openConversationOf } from '../conversations/open-conversation.js';
import { requestUserInput } from '../elicitation/index.js';
import { chatIdOf } from '../interop/chat-events.js';
import { injectToolRendererStyles } from '../renderers/tool-renderer-styles.js';
import { storeOf } from '../session/chat-store.js';
import type { ApprovalCall, ApprovalDecision, SessionFiles, SessionPorts } from '../session/ports.js';
import type { AparteToolCallSegment } from '../types/segments.js';
import type { AparteToolCall, AparteTurnContext } from '../types/tools.js';
import { filesToAttachments } from '../utils/files-to-attachments.js';
import { describeToolInput } from '../utils/tool-input.js';
import { toolNameOf, toolTargetOf } from '../utils/tool-line.js';
import { dispatchLifecycleEvent } from './lifecycle-events.js';
import { runEventObservers } from './run-event-observers.js';
import type { StreamAdapterTarget } from './run-events.js';

/** `config` is the client's; the chat may resolve another, its own. `client`: what only it knows. */
export function pagePorts(target: HTMLElement, config: AparteConfig, client: Pick<SessionPorts, 'turnDone' | 'runsElsewhere'>): SessionPorts {
    // A target may be a stand-in and no element: the client's config is then the chat's.
    const chatConfig = (): AparteConfig => (target instanceof Element ? resolveConfig(target) : config);
    // One per reply, so an observer that throws is reported once for each. A chat writes one
    // reply at a time, or nearly.
    let observed: { messageId: string; tell: ReturnType<typeof runEventObservers> } | undefined;
    return {
        target,
        files: pageFiles,
        chatConfig,
        chatId: () => targetIdOf(target),
        conversationId: () => openConversationOf(target) ?? undefined,
        /**
         * Whether the AI answers in a conversation of `target` (`setAutoReply`): the client's
         * config and the chat's must both say so. A chat with its own config answered by the
         * page's client is turned off on its own config — the one its bubbles and composer read,
         * so the buttons they disable and the turns refused here never disagree.
         */
        autoReplies(conversationId) {
            if (!config.getAutoReply(conversationId)) return false;
            const chat = chatConfig();
            return chat === config || chat.getAutoReply(conversationId);
        },
        ask: (call, signal, turn) => askAtTheComposer(call, signal, turn, target, config),
        // Said by the chat when it is one of aparté's, from the element that speaks for it.
        emitLifecycleEvent: storeOf(target)?.say ?? ((type, detail) => dispatchLifecycleEvent(target, type, detail, targetIdOf(target))),
        observe(event, messageId) {
            if (observed?.messageId !== messageId) {
                const targetId = targetIdOf(target);
                const about: Omit<AparteRunEventContext, 'config'> = { messageId, target: target as unknown as StreamAdapterTarget, ...(targetId !== undefined ? { targetId } : {}) };
                observed = { messageId, tell: runEventObservers(() => [chatConfig(), config, aparteGlobalConfig], about) };
            }
            return observed.tell(event);
        },
        toolStarting(name) {
            const renderer = config.getToolRenderer(name);
            if (renderer) injectToolRendererStyles(name, renderer);
        },
        ...client,
    };
}

/** `FileReader` and not `file.text()`: the test pages of an app (jsdom) have no other. */
const read = (file: File, how: 'readAsDataURL' | 'readAsText'): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader[how](file);
});

const pageFiles: SessionFiles = {
    attach: (files) => filesToAttachments([...files]),
    dataUrl: (file) => read(file, 'readAsDataURL'),
    text: (file) => read(file, 'readAsText'),
    /**
     * From the attachment's `blob` (the `File` a send keeps there), else from a `blob:` or `data:`
     * address — what a storage adapter rebuilds on reload. An address on the web is not fetched: a
     * retry makes no request the send did not make.
     */
    async reopen({ blob, name, type, url }) {
        if (blob) return blob instanceof File ? blob : new File([blob], name, { type: type || blob.type });
        // The bytes, not the Blob `fetch` resolves: a File built from a Blob of another
        // realm (a test's, a frame's) holds its "[object Blob]" text instead.
        const bytes = /^(blob|data):/i.test(url ?? '')
            ? await fetch(url).then((r) => r.arrayBuffer()).catch(() => undefined)
            : undefined;
        return bytes && new File([bytes], name, { type });
    },
};

/**
 * Which chat a render target BELONGS to — the id the lifecycle events must carry.
 *
 * Not `target.id`: the target is whatever renders, and an `<aparte-chat>` shell
 * delegates that to its `.viewport`, which has no id. So every lifecycle event on
 * a shell-shaped chat went out unstamped, and the receive side reads a missing id
 * as "for every chat on the page" — deliberately, so a single-chat page needs no
 * wiring. On a two-chat page one chat's turn therefore drove every composer.
 *
 * The climb is the same rule `aparte-composer._ownTargetId` uses on the receive
 * side, and it has to be, or the two would disagree about which chat is which:
 * the nearest `aparte-chat` / `[data-aparte-chat]` ancestor (or the element
 * itself) that HAS an id. Deliberately not `chatBoundaryOf` — that returns the
 * boundary whether or not it is identified, and an id-less boundary must fall
 * through to the next one up rather than answer "no id".
 */
function targetIdOf(el: HTMLElement): string | undefined {
    return chatIdOf(el) ?? (el.id || undefined);
}

/**
 * What the call would do, as the tool's display draws it for the approval panel
 * (`AparteToolDisplay.approvalPreview`), read from the chat's config, the one the row
 * renders with. `undefined` when the display has none, answers `null`, or throws: the
 * question then shows the arguments alone.
 */
function approvalPreviewOf(call: AparteToolCall, target: HTMLElement): HTMLElement | string | undefined {
    const display = resolveConfig(target).getToolDisplay(call.name);
    try {
        return display?.approvalPreview?.({ id: call.id, name: call.name, input: call.input }) ?? undefined;
    } catch (error) {
        console.warn(`[aparte] The approval preview of "${call.name}" threw; the question shows the arguments alone.`, error);
        return undefined;
    }
}

/**
 * Ask the human at the COMPOSER, and report what they decided.
 *
 * The default channel. Routing through `requestUserInput` puts the decision
 * where every other request for the user already goes, which is the whole point:
 * one queue, one panel slot, one teardown, and the same behaviour whether the
 * request came from a tool handler or from this gate.
 *
 * The tool NAME is the question and its ARGUMENTS are the body, because the
 * arguments are what is being approved — a decision surface that names the act and
 * hides its subject asks for a signature on a blank page. The transcript row stays the
 * anchor, but it is not the only place the call can be read. The panel is capped
 * at 50vh and the block inside it scrolls, so a long input cannot push the options
 * off the surface they are asked on.
 *
 * There is no `aparte-tool-decision` event and no `document` listener that answers
 * one: a decision is answered by a typed presenter registered per config instance,
 * never by a window event. A host
 * that wants to answer programmatically registers an `approvalResolver` (headless,
 * no DOM) or its own presenter, both strictly more capable than an id on an event.
 */
async function askAtTheComposer(
    event: ApprovalCall,
    signal: AbortSignal,
    turn: AparteTurnContext,
    target: HTMLElement,
    config: AparteConfig,
): Promise<ApprovalDecision> {
    // Who asks, when it is a sub-agent with a name: an id is not a word for a person.
    const agentName = event.agent?.name?.trim();
    const preview = approvalPreviewOf(event, target);
    const answer = await requestUserInput({
        kind: 'approval',
        /*
         * A function, like the option labels below, and for the same reason: the
         * FRAME is locale text and follows a language switch while the question is
         * open. The tool's NAME is substituted into it and never translated — it is
         * wire format, the identifier the model called.
         */
        message: () => {
            const loc = config.getLocale();
            // The call as its row names it — the label the app declared, then what it
            // targets — read from the chat's config, the one the row renders with.
            const chat = resolveConfig(target);
            const call = {
                id: `tool-${event.id}`, type: 'tool_call', status: 'awaiting-approval',
                toolCall: { id: event.id, name: event.name, input: event.input },
            } as AparteToolCallSegment;
            const name = toolNameOf(call, chat).text;
            const what = toolTargetOf(call, chat);
            const tool = what ? `${name} ${what}` : name;
            if (!agentName) return (loc.approvalAsk ?? 'Allow {tool}?').replace('{tool}', () => tool);
            // One pass, so a name that reads "{tool}" is not filled in a second time.
            return (loc.approvalAskBy ?? 'Allow {tool} for {agent}?')
                .replace(/\{(agent|tool)\}/g, (_, key: string) => (key === 'agent' ? agentName : tool));
        },
        // A plain string, not a function: the arguments are the model's — its JSON, or
        // the tool's own formatter's reading of it — and do not change with the
        // language. Same text the transcript row shows, from the same function and the
        // same config — the chat's, which the row renders with — so the two surfaces
        // cannot disagree about what is being run.
        details: describeToolInput(event.input, resolveConfig(target).getToolInputFormatter(event.name)),
        // Functions, not strings, same as the question: these follow a language
        // switch while the request is open, which a resolved string cannot.
        options: [
            { value: 'allow', label: () => config.getLocale().approveTool ?? 'Approve', tone: 'affirm' },
            { value: 'deny', label: () => config.getLocale().rejectTool ?? 'Reject', tone: 'deny' },
        ],
        signal,
        target,
        ...(preview !== undefined ? { preview } : {}),
        // Which turn asks: a presenter of the app's own files the request under it.
        messageId: turn.messageId,
        ...(turn.conversationId ? { conversationId: turn.conversationId } : {}),
    });
    // `decline` is the corner escape, which for a decision means "not this": the
    // safe reading of an unanswered approval is never "go ahead".
    if (answer.action !== 'accept') return { approved: false, by: 'person' };
    const content = answer.content as { option?: string; instruction?: string } | undefined;
    const instruction = content?.instruction?.trim();
    // Typed text with no option chosen IS the refusal — "no, do this instead" — so
    // the instruction alone denies. An option decides on its own.
    if (instruction) return { approved: false, instruction, by: 'person' };
    return content?.option === 'allow' ? { approved: true } : { approved: false, by: 'person' };
}
