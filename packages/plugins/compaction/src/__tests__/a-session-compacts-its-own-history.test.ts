// @vitest-environment jsdom
/**
 * A session with no page (`createChatSession`) on a config that compacts: its own history is
 * summarised before a request that would not fit, and never the one of a chat the page shows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChatSession, type AparteMessage } from '@aparte/core';
import { disposeAll, makeConfig, makeTarget, setup } from './helpers.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { disposeAll(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const long = (from: string): AparteMessage[] => Array.from({ length: 12 }, (_, i) =>
    ({ id: `${from}${i}`, role: i % 2 ? 'assistant' : 'user', content: `${from}${i} ${'word '.repeat(300)}`, timestamp: i, status: 'completed' }) as AparteMessage);

describe('compaction in a session with no page', () => {
    it.each([['beside a chat of the page', true], ['alone', false]])('summarises its own history, %s', async (_where, beside) => {
        const shown = makeTarget(long('page'));
        if (beside) {
            const chat = Object.assign(document.createElement('aparte-chat'), { getMessages: () => shown.getMessages(), updateMessage: shown.updateMessage.bind(shown) });
            document.body.append(chat);
        }
        const { cfg, calls } = makeConfig('SUMMARY', 4_000);
        cfg.setModelConfig({ ...cfg.getModelConfig() });
        setup({}, cfg);
        const session = createChatSession({ config: cfg, initial: long('session') });
        await session.send('hi');
        expect(session.getMessages().filter((m) => m.contextSummary)).toHaveLength(1);
        expect(shown.getMessages().filter((m) => m.contextSummary)).toHaveLength(0);
        const read = JSON.stringify(calls[0]!.request.messages);
        expect(read).toContain('session0');
        expect(read).not.toContain('page0');
        session.dispose();
    });
});
