/** What the chat says, in the ten languages: one word for one act, and one way to write three dots and an apostrophe. */
import { describe, expect, it } from 'vitest';
import { APARTE_DEFAULT_LOCALE as en } from '@aparte/core';
import * as languages from '../index.js';

describe.each(Object.entries({ en, ...languages }))('%s', (_, locale) => {
    const words = Object.entries(locale).filter((entry): entry is [string, string] => typeof entry[1] === 'string');

    it('asks again with one word, wherever it is asked', () => {
        expect(locale.triggersRetry).toBe(locale.retry);
    });

    it('writes … and ’', () => {
        expect(words.length).toBeGreaterThan(150);
        expect(words.filter(([, text]) => /\.\.\.|\p{L}'\p{L}/u.test(text))).toEqual([]);
    });
});

it('calls what the model says a reply', () => {
    const said = Object.entries(en).filter(([, text]) => typeof text === 'string' && /\bresponse\b/i.test(text));
    expect(said).toEqual([]);
    expect([en.feedbackPositive, en.previousResponse, en.errorTimeout]).toEqual(['Good reply', 'Previous reply', 'The reply took too long. Try again in a moment.']);
});
