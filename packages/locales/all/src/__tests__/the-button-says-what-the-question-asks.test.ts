/**
 * An approval asks with a verb, and its button answers with the same one: « Allow run_command? » is
 * answered by « Allow ». In every language, whoever asks; and what a refused call is called afterwards
 * is the button's word too.
 */
import { describe, expect, it } from 'vitest';
import { APARTE_DEFAULT_LOCALE as en } from '@aparte/core';
import * as languages from '../index.js';

const LANGUAGES = { en, ...languages };

it('reads the ten languages', () => expect(Object.keys(LANGUAGES)).toHaveLength(10));

describe.each(Object.entries(LANGUAGES))('%s', (_, locale) => {
    const low = (key: string): string => String(locale[key as keyof typeof locale]).toLocaleLowerCase(locale.tag || 'en');

    it.each(['approvalAsk', 'approvalAskBy'])('%s says the word of the button', (question) => {
        expect(low(question)).toContain(low('approveTool'));
    });
});

it('says Allow and Deny in English, Autoriser and Refuser in French', () => {
    expect([en.approveTool, en.rejectTool, en.toolRejected]).toEqual(['Allow', 'Deny', 'Denied']);
    expect([languages.fr.approveTool, languages.fr.rejectTool, languages.fr.toolRejected]).toEqual(['Autoriser', 'Refuser', 'Refusé']);
});
