/**
 * `@aparte/core/logic`: what it exports, and that it is the root's own code under another name.
 *
 * That it needs no page is not tested here but compiled: `tsconfig.logic.json` type-checks it
 * without the DOM library.
 *
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import * as logic from '../logic.js';
import * as root from '../index.node.js';
import type { Element as LogicElement, Event as LogicEvent, HTMLElement as LogicHTMLElement } from '../types/dom.js';

const VALUES = [
    'APARTE_CONVERSATION_SCHEMA_VERSION', 'APARTE_DEFAULT_LOCALE', 'APARTE_STREAM_END_HEADER',
    'AparteBackendTransport', 'AparteConversationManager', 'AparteDirectTransport', 'AparteError', 'AparteErrorCode',
    'AparteLogicConfig', 'AparteMessageRepository', 'AparteStreamParser',
    'authorTypeOf', 'contentToText', 'createAgentStreamRunner', 'createChatSession', 'createModelCatalogue', 'createSegmentList',
    'estimateTokens', 'estimateWireTokens', 'formatDuration', 'historyFromCheckpoint', 'isAwaitingReply',
    'isFormatAdapter', 'isModelReply', 'isSegmentSettled', 'linkConversation', 'measureContext', 'parseAparteEventStream',
    'parseMarkdownToSegments', 'pluralize', 'readableToAsyncIterable', 'runSubAgent', 'segmentDuration', 'segmentTiming',
    'startSubAgent', 'toolRefusal', 'uuid', 'withoutAbandonedTurns',
];

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

describe('@aparte/core/logic', () => {
    it('exports these values and no other', () => {
        expect(Object.keys(logic).sort()).toEqual([...VALUES].sort());
    });

    it("is the root's own code: an app that loads both holds one of each", () => {
        const here = logic as Record<string, unknown>;
        const there = root as Record<string, unknown>;
        for (const name of VALUES) {
            if (name === 'AparteLogicConfig') continue;
            expect(there[name], name).toBeDefined();
            expect(here[name], name).toBe(there[name]);
        }
        expect(new root.AparteConfig()).toBeInstanceOf(logic.AparteLogicConfig);
    });

    it("names the page's own types where there is a page", () => {
        // Judged by `typecheck:tests`: the type files import these under the global's name, so a
        // public signature must read the same to an app that has the DOM library.
        const same: [Same<LogicElement, Element>, Same<LogicHTMLElement, HTMLElement>, Same<LogicEvent, Event>] = [true, true, true];
        expect(same).toEqual([true, true, true]);
    });
});
