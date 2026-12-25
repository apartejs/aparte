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
/** What a screen drawn without a page asks for: on a page, core reads these for it, and the root does not have them. */
const FOR_A_NATIVE_SCREEN = ['describeToolInput', 'errorSentence', 'fillActions', 'fillButton', 'fillField', 'showHidden', 'toolInputLines'];

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

describe('@aparte/core/logic', () => {
    it('exports these values and no other', () => {
        expect(Object.keys(logic).sort()).toEqual([...VALUES, ...FOR_A_NATIVE_SCREEN].sort());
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

    it('gives a native screen its roles filled in, and the sentence of an error', () => {
        const onAct = (): void => undefined;
        const button = logic.fillButton({ label: 'Send', onAct } satisfies logic.RoleAsk<unknown>['button']);
        expect(button).toEqual({
            label: 'Send', description: null, badge: null, icon: null, iconOnly: false, tone: 'neutral', emphasis: 'soft',
            size: 'md', shape: 'auto', disabled: false, pressed: null, expanded: null, keys: null, onAct,
        } satisfies logic.RoleProps<unknown>['button']);
        expect(logic.fillActions({ label: 'Reply', items: [{ id: 'retry', label: 'Retry' }], onAct }).items[0]).toMatchObject({ id: 'retry', menu: null });
        expect(logic.fillField({ label: 'Message', onValue: () => undefined })).toMatchObject({ value: '', onEnter: null });
        const config = new logic.AparteLogicConfig();
        expect(logic.errorSentence('NET_ERROR', (key) => config.t(key))).toBe(logic.APARTE_DEFAULT_LOCALE.errorUnreachable);
        expect(logic.describeToolInput({ file: 'a\u202Eb' })).toBe('{\n  "file": "a\\u202Eb"\n}');
        expect(logic.describeToolInput({})).toBe('');
        expect(logic.toolInputLines({ to: 'a\u202Eb', command: 'ls' })).toEqual([{ value: 'ls', code: true }, { name: 'to', value: 'a\\u202Eb' }] satisfies logic.AparteToolInputLine[]);
        expect(logic.toolInputLines({})).toBeNull();
        expect(logic.showHidden('a\u202Eb')).toBe('a\\u202Eb');
        const icon: logic.IconName = 'send';
        expect(icon).toBe('send');
    });

    it("names the page's own types where there is a page", () => {
        // Judged by `typecheck:tests`: the type files import these under the global's name, so a
        // public signature must read the same to an app that has the DOM library.
        const same: [Same<LogicElement, Element>, Same<LogicHTMLElement, HTMLElement>, Same<LogicEvent, Event>] = [true, true, true];
        expect(same).toEqual([true, true, true]);
    });
});
