/**
 * The half of the config that needs no page: models, keys, transport, prompt, tools, approvals,
 * conversation settings and words, in a class of its own that a server or a mobile app creates.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../logic-config.js';
import { AparteConfig } from '../aparte-config.js';
import { APARTE_DEFAULT_LOCALE } from '../locale.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteTransport } from '../../transport/types.js';

const oneModel = {
    id: 'only',
    name: 'Only',
    getModels: () => [{ id: 'm', name: 'M', provider: 'only' }],
} as unknown as AparteAIProvider;

describe('AparteLogicConfig, without a page', () => {
    it('selects the one model of the one provider, and tells its listeners once', () => {
        expect(typeof document).toBe('undefined');
        const config = new AparteLogicConfig();
        const heard = vi.fn();
        config.subscribe(heard);
        config.registerAIProvider(oneModel);
        expect(config.getCurrentModel()?.id).toBe('m');
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it('speaks the locale it is given', () => {
        const config = new AparteLogicConfig();
        const before = config.t('maxTurnsReached');
        config.setLocale({ ...APARTE_DEFAULT_LOCALE, maxTurnsReached: 'Assez.' });
        expect(before).toBe(APARTE_DEFAULT_LOCALE.maxTurnsReached);
        expect(config.t('maxTurnsReached')).toBe('Assez.');
    });

    it('reset() forgets the rest, keeps the transport and the listeners, and says so once', () => {
        const config = new AparteLogicConfig();
        const transport: AparteTransport = { chat: () => Promise.reject(new Error('unused')) };
        config.setTransport(transport);
        config.registerAIProvider(oneModel);
        config.registerTool({ name: 't', description: '', inputSchema: {} }, async (call) => ({ toolCallId: call.id, content: '' }));
        config.setSystemPrompt('Be brief.');
        const heard = vi.fn();
        config.subscribe(heard);
        config.reset();
        expect(heard).toHaveBeenCalledTimes(1);
        expect(config.getAIProviders()).toEqual([]);
        expect(config.hasSelectedModel()).toBe(false);
        expect(config.getTools()).toEqual([]);
        expect(config.getSystemPromptTemplate()).toBeUndefined();
        expect(config.getTransport()).toBe(transport);
    });

    it("is what the page's config extends", () => {
        expect(new AparteConfig()).toBeInstanceOf(AparteLogicConfig);
    });
});
