/**
 * @aparte/plugin-ask-user
 *
 * The built-in `ask_user` tool — a thin adapter over the core elicitation
 * primitive. The AI asks the user a structured choice; the handler forwards it to
 * `requestUserInput`, presented by `<aparte-elicitation>` (or the semantic
 * `<aparte-ask-user>` alias registered by importing this package).
 *
 * Usage:
 *   import { setupAskUser } from '@aparte/plugin-ask-user';
 *   setupAskUser();   // registers the tool + hides its bubble segment
 *   // mount <aparte-elicitation> (or <aparte-ask-user>) in your chat
 */

import { aparteGlobalConfig, contextConfig, registerSegmentRenderer, type AparteConfig } from '@aparte/core';
import { createAskUserTool, askUserHandler, type AskUserSetupOptions } from './ask-user.js';
import { questionReceiptRenderer } from './question-receipt.renderer.js';
import { buildReceipt } from './receipt.js';

// Register the <aparte-ask-user> semantic alias (subclass of <aparte-elicitation>).
import './aparte-ask-user.js';

/**
 * Register the `ask_user` tool + its handler, and hide its bubble segment
 * (it is a UI-only tool presented via the elicitation panel, not a tool pill).
 * Explicit setup — rather than a top-level import side-effect — keeps the
 * aparteGlobalConfig singleton mutation predictable in SSR/test and tree-shaking
 * friendly. Call once at application startup.
 */
export function setupAskUser(options: AskUserSetupOptions = {}, config: AparteConfig = aparteGlobalConfig): void {
    // The bounds the schema puts on the model are the HOST's, so they arrive here
    // rather than being frozen into a constant. Defaults are the normal call.
    const tool = createAskUserTool(options);
    config.registerTool(tool, askUserHandler);

    if (options.receipt === false) {
        // Hidden, not drawn as nothing by a renderer: the call stays in the message and
        // in the history the model reads on later turns, which an empty render lost.
        config.registerToolDisplay(tool.name, { hidden: true });
        return;
    }

    /*
     * The conversation keeps the record.
     *
     * This used to be `render: () => ''` — render nothing, "it is a UI-only tool" —
     * and the panel lives in the composer, so once it was answered the transcript
     * held no trace that the assistant had asked anything or that the user had
     * answered. Scroll back and the exchange is simply missing, which is not what a
     * conversation is for; every product that asks a structured question puts the
     * question and the chosen answer in the thread.
     *
     * The pieces were all here and wired to nothing: `questionReceiptRenderer` has
     * existed with its own markup, styles and eleven tests, exported and registered
     * by nobody, while the renderer that WOULD have shown something returned the
     * empty string. Another consequence of a surface no example ever ran.
     *
     * Registered too, so its `getStyles()` reaches the document and an app that
     * builds `question-receipt` segments of its own gets the same card.
     */
    registerSegmentRenderer(questionReceiptRenderer, config);
    config.registerToolRenderer(tool.name, {
        // The structured twin rides along: the receipt reads it first and only parses
        // the prose for a result that came from elsewhere. It was left out here, so
        // the structured path the receipt exists for was never taken on the real one.
        render: (segment) => buildReceipt({
            input: segment.toolCall.input, result: segment.result, structuredResult: segment.structuredResult,
            unanswered: segment.status === 'aborted' || segment.status === 'failed',
        }),
        // The one locale string a receipt draws; the questions and answers are the model's
        // and the person's, in whatever language they were written.
        relabel: (element) => {
            for (const line of element.querySelectorAll('.aparte-question-receipt__answer--declined')) {
                line.textContent = contextConfig().t('questionDeclined');
            }
        },
    });
}

export { createAskUserTool, askUserHandler, ASK_USER_DECLINED } from './ask-user.js';
export type { AskUserToolOptions, AskUserSetupOptions, AskUserAnswer, AskUserStructuredResult } from './ask-user.js';
export type { AskUserOption, AskUserItem, AskUserDetail } from './ask-user.js';

export { AparteAskUser } from './aparte-ask-user.js';

export { questionReceiptRenderer } from './question-receipt.renderer.js';
export { buildReceipt, receiptRows } from './receipt.js';
export type { ReceiptRow, ReceiptSource } from './receipt.js';
export type { QuestionReceiptSegment } from './question-receipt.renderer.js';

export type { AparteTool, AparteToolHandler, AparteToolCall, AparteToolResult } from '@aparte/core';

// The element described for a framework wrapper — `createAparteElement(askUserElement)` in React,
// `AparteVueElement<typeof askUserElement>` and `AparteSvelteElement<typeof askUserElement>` in Vue and
// Svelte. Data only, generated from the manifest: it defines nothing.
export { askUserElement } from './generated/element-specs.js';
