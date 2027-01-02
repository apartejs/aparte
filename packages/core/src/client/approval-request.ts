/**
 * An approval, put to a person at the composer of its chat. Shared by every way a page shows a chat.
 *
 * Going through the chat's elicitation presenter puts the decision where every other request for
 * the user already goes, which is the whole point: one queue, one panel slot, one teardown, and the
 * same behaviour whether the request came from a tool handler or from this gate.
 *
 * There is no `aparte-tool-decision` event and no `document` listener that answers one: a decision
 * is answered by a typed presenter registered per config instance, by an `approvalResolver`
 * (headless, no DOM), or through the session's own list (`answer`), never by a window event.
 */
import type { AparteConfig } from '../config/aparte-config.js';
import { resolveConfig } from '../config/config-context.js';
import type { AparteApprovalAnswer, AparteElicitationRequest, AparteElicitationResult } from '../elicitation/types.js';
import type { AparteWaitingAnswer, AparteWaitingApproval, ChatWaits } from '../session/chat-waits.js';
import type { AparteToolCallSegment } from '../types/segments.js';
import type { AparteApprovalScope, AparteTurnContext } from '../types/tools.js';
import { showHidden } from '../utils/hidden-text.js';
import { describeToolInput, toolInputLines } from '../utils/tool-input.js';
import { toolAskedOf } from '../utils/tool-line.js';
import { wordOf } from '../config/locale.js';

/**
 * What the call would do, as the tool's display draws it for the approval panel
 * (`AparteToolDisplay.approvalPreview`), read from the chat's config, the one the row
 * renders with. `undefined` when the display has none, answers `null`, or throws: the
 * question then shows the arguments alone.
 */
function previewOf({ id, name, input }: AparteWaitingApproval, chat: AparteConfig): HTMLElement | string | undefined {
    try {
        return chat.getToolDisplay(name)?.approvalPreview?.({ id, name, input: input as Record<string, unknown> }) ?? undefined;
    } catch (error) {
        console.warn(`[aparte] The approval preview of "${name}" threw; the question shows the arguments alone.`, error);
        return undefined;
    }
}

/** A wider yes among the panel's options: no id an app chose reads as a plain yes or no. */
const scopeOption = ({ id }: AparteApprovalScope): string => `allow:${id}`;

/**
 * The tool NAME is the question and its ARGUMENTS are the body, because the arguments are what is
 * being approved — a decision surface that names the act and hides its subject asks for a signature
 * on a blank page. The transcript row stays the anchor, but it is not the only place the call can be
 * read. The panel is capped at 50vh and the block inside it scrolls, so a long input cannot push the
 * options off the surface they are asked on.
 *
 * `words` is the config whose language asks; `chat` the one the row is drawn with.
 */
function approvalRequest(item: AparteWaitingApproval, words: AparteConfig, chat: AparteConfig): AparteElicitationRequest {
    // Who asks, when it is a sub-agent with a name: an id is not a word for a person.
    const agentName = showHidden(item.agent?.name?.trim() ?? '');
    const input = item.input as Record<string, unknown>;
    const preview = previewOf(item, chat);
    const lines = toolInputLines(input, chat.getToolInputFormatter(item.name));
    const details = describeToolInput(input, chat.getToolInputFormatter(item.name));
    return {
        kind: 'approval',
        /*
         * A function, like the option labels below, and for the same reason: the
         * FRAME is locale text and follows a language switch while the question is
         * open. The tool's NAME is substituted into it and never translated — it is
         * wire format, the identifier the model called.
         */
        message: () => {
            const loc = words.getLocale();
            // The call as its row names it: the label the app declared, then what it targets.
            const call = {
                id: `tool-${item.id}`, type: 'tool_call', status: 'awaiting-approval',
                toolCall: { id: item.id, name: item.name, input },
            } as AparteToolCallSegment;
            const tool = toolAskedOf(call, chat, details !== '');
            const ask = !agentName
                ? wordOf(loc, 'approvalAsk').replace('{tool}', () => tool)
                // One pass, so a name that reads "{tool}" is not filled in a second time.
                : wordOf(loc, 'approvalAskBy')
                    .replace(/\{(agent|tool)\}/g, (_, key: string) => (key === 'agent' ? agentName : tool));
            return item.mayHaveRun ? `${ask} ${wordOf(loc, 'approvalMayHaveRun')}` : ask;
        },
        // A plain string, not a function: the arguments are the model's — its JSON, or
        // the tool's own formatter's reading of it — and do not change with the
        // language. Same text the transcript row shows, from the same function and the
        // same config, so the two surfaces cannot disagree about what is being run.
        details,
        ...(lines ? { detailLines: lines } : {}),
        // Functions, not strings, same as the question: these follow a language
        // switch while the request is open, which a resolved string cannot.
        options: [
            { value: 'allow', label: () => wordOf(words.getLocale(), 'approveTool'), tone: 'affirm' },
            ...(item.scopes ?? []).map((scope) => ({
                value: scopeOption(scope), label: scope.label, tone: 'affirm' as const,
                ...(scope.description ? { description: scope.description } : {}),
            })),
            { value: 'deny', label: () => wordOf(words.getLocale(), 'rejectTool'), tone: 'deny' },
        ],
        ...(preview !== undefined ? { preview } : {}),
    };
}

/** What the panel says of an approval, as an answer to it. */
function approvalAnswer(answer: AparteElicitationResult, { scopes = [] }: AparteWaitingApproval): AparteWaitingAnswer {
    // `decline` is the corner escape, which for a decision means "not this": the
    // safe reading of an unanswered approval is never "go ahead".
    if (answer.action !== 'accept') return { action: 'decline' };
    const content = answer.content as AparteApprovalAnswer | undefined;
    // Typed text with no option chosen IS the refusal — "no, do this instead" — so
    // the instruction alone denies. An option decides on its own.
    const reason = content?.instruction?.trim();
    if (reason) return { action: 'decline', reason };
    const scope = scopes.find((s) => scopeOption(s) === content?.option);
    if (scope) return { action: 'accept', scope: scope.id };
    return content?.option === 'allow' ? { action: 'accept' } : { action: 'decline' };
}

/**
 * Ask on the page: the panel over the composer of the chat `target` is in, or the presenter an app
 * registered. It shows what the list holds, one at a time, and answers it; it keeps nothing.
 */
export function askOnPage(waits: ChatWaits, target: HTMLElement, words: AparteConfig): () => void {
    return waits.showIn((item, request, signal) => {
        const chat = resolveConfig(target);
        if (item.kind === 'question') return chat.askNear({ ...(request as AparteElicitationRequest), target, signal }) as Promise<AparteWaitingAnswer>;
        const { conversationId } = request as AparteTurnContext;
        return chat.askNear({
            ...approvalRequest(item, words, chat), target, signal,
            // Which turn asks: a presenter of the app's own files the request under it.
            messageId: item.messageId,
            ...(conversationId ? { conversationId } : {}),
        }).then((answer) => approvalAnswer(answer, item));
    });
}

/**
 * A conversation that goes on with no chat to show it asks nobody on the page. What waits in it is told to an app that
 * gathers what waits for the person (`observeElicitations`), which may answer there; else it waits for them to come back.
 */
export function askUnseen(waits: ChatWaits, chat: AparteConfig, open: () => string | undefined): () => void {
    return waits.showIn((item, request, signal) => {
        const conversationId = (request as { conversationId?: string } | undefined)?.conversationId ?? open();
        const from = { signal, ...(conversationId ? { conversationId } : {}) };
        if (item.kind === 'question') return chat.askUnseen({ ...(request as AparteElicitationRequest), ...from }) as Promise<AparteWaitingAnswer>;
        return chat.askUnseen({ ...approvalRequest(item, chat, chat), ...from, messageId: item.messageId }).then((answer) => approvalAnswer(answer, item));
    }, true);
}
