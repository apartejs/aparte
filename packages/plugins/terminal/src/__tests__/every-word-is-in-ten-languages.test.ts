/**
 * Every word the plugin says is in the ten languages `@aparte/locales` ships: a key missing one falls
 * back to English in that chat. A word with a slot keeps it, or the number is lost there; a count
 * keeps the plural forms its language needs.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { aparteGlobalConfig } from '@aparte/core';
import { WORDS, word, type WordKey } from '../words.js';

const LANGUAGES = ['en', 'fr', 'de', 'es', 'it', 'ja', 'ko', 'pt', 'ru', 'zh'] as const;

afterEach(() => aparteGlobalConfig.reset());

describe('the word table', () => {
    it.each(Object.keys(WORDS) as WordKey[])('has %s in every language, with its number', (key) => {
        const table = WORDS[key] as Record<string, string>;
        const counts = /^(one|other):/.test(table.en!);
        for (const language of LANGUAGES) {
            const text = table[language]!;
            expect(text, `${key} in ${language}`).toBeTruthy();
            expect(/^(one|other):/.test(text), `${key} counts in ${language}`).toBe(counts);
            for (const form of counts ? text.split('|') : [text]) expect(form.includes('{n}'), `${key} in ${language}`).toBe(table.en!.includes('{n}'));
        }
    });

    it("says a word in the chat's language, the app's own first", () => {
        aparteGlobalConfig.extendLocale({ tag: 'de' });
        expect(word(aparteGlobalConfig, 'terminalNoOutput')).toBe('Keine Ausgabe');
        aparteGlobalConfig.extendLocale({ terminalNoOutput: 'Nichts' } as never);
        expect(word(aparteGlobalConfig, 'terminalNoOutput')).toBe('Nichts');
    });

    it('counts as the language does', () => {
        expect(word(aparteGlobalConfig, 'terminalLinesAbove', 1)).toBe('1 line above');
        expect(word(aparteGlobalConfig, 'terminalExit', 127)).toBe('exit 127');
        aparteGlobalConfig.extendLocale({ tag: 'ru-RU' });
        expect(word(aparteGlobalConfig, 'terminalLinesAbove', 3)).toBe('3 строки выше');
        expect(word(aparteGlobalConfig, 'terminalLinesAbove', 11)).toBe('11 строк выше');
    });
});
