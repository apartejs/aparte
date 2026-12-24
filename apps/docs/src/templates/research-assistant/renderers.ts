/**
 * How the research assistant's turn reads in the transcript. Core draws every tool call as one
 * quiet row; this file replaces that row for the one tool whose result is worth seeing, and
 * leaves read_page on the default row with a summary of its own:
 *
 * - web_search: its results as @aparte/plugin-cards' link card, one row a source.
 * - create_artifact: the plugin's own card, on one line (`open: 'line'`, in app.ts).
 * - read_page: the default row, naming the page it read.
 * - reasoning: "Thought for 2.1s" once the plan is written, in place of "Thinking".
 *
 * Every renderer returns DOM built with textContent, never a string of markup: the tool's input
 * and result are the model's, and a string would be inserted as HTML.
 */
import {
    aparteGlobalConfig,
    getSegmentRenderer,
    isSegmentSettled,
    registerDefaultRenderers,
    registerSegmentRenderer,
    segmentDuration,
    type AparteThinkingSegment,
} from '@aparte/core';
import { setupLinkCard } from '@aparte/plugin-cards/link';
import { domainOf } from './sources';
import type { SearchResult } from './tools';

/** "Thinking" → "Thought for 2.1s", once the span is closed. Core measures it and draws nothing. */
function writeDuration(host: HTMLElement, segment: AparteThinkingSegment): void {
    if (!isSegmentSettled(segment)) return;
    const ms = segmentDuration(segment);
    const label = host.querySelector('.aparte-thinking-label');
    if (!label) return;
    label.textContent = ms === undefined ? 'Thought' : ms < 1000 ? 'Thought for <1s' : `Thought for ${(ms / 1000).toFixed(1)}s`;
}

export function registerResearchRenderers(): void {
    // The results as @aparte/plugin-cards' link card, one row a page: the site's mark, the
    // title, the site. Its heading names the search, the call's query while it runs.
    setupLinkCard({
        tool: 'web_search',
        map: (result: SearchResult) => ({ title: `Searched “${result.query}”`, links: result.results }),
        mapInput: (input) => ({ title: `Searching “${String(input['query'] ?? '')}”` }),
        variant: 'compact',
    });
    aparteGlobalConfig.registerToolSummary('read_page', (segment) => {
        const url = String(segment.toolCall.input['url'] ?? '');
        return domainOf(url);
    });

    // The built-in reasoning block, with its label rewritten: its root, `setup` and `update`
    // are kept, because the bubble patches the block in place through them. The built-ins
    // are registered first: until then there is no `thinking` renderer to wrap.
    registerDefaultRenderers();
    const thinking = getSegmentRenderer('thinking');
    if (!thinking) return;
    registerSegmentRenderer<AparteThinkingSegment>({
        type: 'thinking',
        render(segment) {
            const out = thinking.render(segment);
            const host = typeof out === 'string' ? (document.createRange().createContextualFragment(out).firstElementChild as HTMLElement) : out;
            writeDuration(host, segment);
            return host;
        },
        setup: (element, segment) => thinking.setup?.(element, segment),
        update(element, segment) {
            thinking.update?.(element, segment);
            writeDuration(element, segment);
        },
    });
}
