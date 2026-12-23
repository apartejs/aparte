/**
 * The page's config announces a change to its own listeners first, then to the page, and a
 * `reset()` announces once, when the display and the logic are both back to their defaults.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig } from '../aparte-config.js';

const told: string[] = [];
const onPage = (event: Event): void => { told.push(`page:${(event as CustomEvent).detail.modelConfig.defaultModel ?? '-'}`); };
window.addEventListener('aparte-config-change', onPage);

afterEach(() => { told.length = 0; });

describe('AparteConfig, on a page', () => {
    it('tells its listeners, then the page', () => {
        const config = new AparteConfig();
        config.subscribe(() => told.push('listener'));
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        expect(told).toEqual(['listener', 'page:m']);
    });

    it('reset() tells each once, with nothing left of the display or the logic', () => {
        const config = new AparteConfig();
        const markdown = vi.fn((raw: string) => raw);
        config.setMarkdownProvider(markdown);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        told.length = 0;
        config.subscribe(() => {
            config.renderMarkdown('x');
            told.push(`listener:${config.hasSelectedModel()}:${markdown.mock.calls.length}`);
        });
        config.reset();
        expect(told).toEqual(['listener:false:0', 'page:-']);
    });
});
