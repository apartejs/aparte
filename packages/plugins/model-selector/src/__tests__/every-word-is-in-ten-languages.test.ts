/**
 * Every word this plugin says is in the ten languages `@aparte/locales` ships.
 *
 * A key missing a language falls back to English in that chat: one word in the wrong language
 * beside every other word of the composer, and nothing else would notice.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { WORDS, word } from '../words.js';

const LANGUAGES = ['en', 'fr', 'de', 'es', 'it', 'ja', 'ko', 'pt', 'ru', 'zh'] as const;

afterEach(() => aparteGlobalConfig.reset());

describe('the word table', () => {
    it.each(Object.keys(WORDS) as Array<keyof typeof WORDS>)('has %s in every language', (key) => {
        const table = WORDS[key] as Record<string, string>;
        for (const language of LANGUAGES) expect(table[language], `${key} in ${language}`).toBeTruthy();
    });

    it("says a word in the chat's language, the app's own first", () => {
        aparteGlobalConfig.extendLocale({ tag: 'de' });
        expect(word(aparteGlobalConfig, 'reasoningLevel')).toBe('Überlegung');
        aparteGlobalConfig.extendLocale({ reasoningLevel: 'Denktiefe' } as never);
        expect(word(aparteGlobalConfig, 'reasoningLevel')).toBe('Denktiefe');
    });
});
