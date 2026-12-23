// @vitest-environment jsdom
/**
 * A sub-agent's tool that crashes is the sub-agent's failure, not the run's.
 *
 * When the run's own handler throws, the run ends on that same error, and the client labels
 * it a tool's failure rather than a network or provider error (`toolCrash`). A sub-agent's
 * crash is answered inside its call — the sub-agent fails, the tool decides what the model
 * reads — so it must not relabel an error the run ends on later, even one with the same text.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { turnHarness, type TurnHarness } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';
import { AparteError, AparteErrorCode } from '../../types/errors.js';
import type { AparteStreamRunner } from '../stream-adapter.js';

function makeConfig(): AparteConfig {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    return cfg;
}

/** A run whose call `c2` crashes with `Failed to fetch` — the sub-agent's when `agentId` is set — and which then fails with a network error of the same text. */
const runner = (agentId?: string): AparteStreamRunner => async (opts) => {
    opts.emitter({ type: 'run-start' });
    opts.emitter({ type: 'turn-start' });
    opts.emitter({ type: 'tool-start', toolCallId: 'c1', name: 'delegate', input: {} });
    if (agentId) opts.emitter({ type: 'agent-start', agentId, toolCallId: 'c1' });
    opts.emitter({ type: 'tool-start', toolCallId: 'c2', name: 'fetch_page', input: {}, ...(agentId ? { agentId } : {}) });
    opts.emitter({ type: 'tool-failed', toolCallId: 'c2', error: 'Failed to fetch', ...(agentId ? { agentId } : {}) });
    if (agentId) opts.emitter({ type: 'agent-end', agentId, status: 'failed', error: 'Failed to fetch' });
    throw new TypeError('Failed to fetch');
};

let harness: TurnHarness;

/**
 * The error the run ended on, read from `aparte-message-error`. The event carries an
 * `AparteError`: the run's own when the client labelled it a tool's (`UNKNOWN_ERROR`), else a
 * wrapper the client put around it with the code read from the error itself, whose
 * `originalError` is what the run threw.
 */
const errorOfTheTurn = async (streamRunner: AparteStreamRunner): Promise<unknown> => {
    harness = turnHarness({ config: makeConfig(), streamRunner });
    let said!: AparteError;
    harness.chat.addEventListener('aparte-message-error', (e) => { said = (e as CustomEvent<{ error: AparteError }>).detail.error; });
    await harness.send('hi');
    return said.code === AparteErrorCode.UNKNOWN_ERROR ? said : said.originalError;
};

afterEach(() => { harness.dispose(); vi.restoreAllMocks(); });

describe('a crash', () => {
    it('of the run\'s own tool is labelled the tool\'s', async () => {
        const error = await errorOfTheTurn(runner());
        expect(error).toBeInstanceOf(AparteError);
        expect((error as AparteError).code).toBe(AparteErrorCode.UNKNOWN_ERROR);
    });

    it('of a sub-agent\'s tool leaves the run\'s error as it was', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const error = await errorOfTheTurn(runner('a1'));
        expect(error).toBeInstanceOf(TypeError);
        expect(error).not.toBeInstanceOf(AparteError);
    });
});
