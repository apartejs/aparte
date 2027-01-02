import { afterEach, describe, expect, it } from 'vitest';
import { AparteConfig, aparteGlobalConfig } from '@aparte/core';
import * as locales from '../../../../locales/all/src/index.js';
import { browserSpeech } from '../browser.js';
import type { SpeechEngine } from '../engine.js';
import { engineOf, retire, runsHere, setupSpeech } from '../setup.js';
import { WORDS, word, type WordKey } from '../words.js';

const engine = (): SpeechEngine => ({ ...browserSpeech(), supported: () => true });
const undo: Array<() => void> = [];
afterEach(() => { for (const u of undo.splice(0)) u(); });

describe('setupSpeech', () => {
    it('names the engine of a config, and takes it back', () => {
        const theirs = engine();
        const before = engineOf(aparteGlobalConfig);
        const off = setupSpeech({ engine: theirs });
        expect(engineOf(aparteGlobalConfig)).toBe(theirs);
        off();
        expect(engineOf(aparteGlobalConfig)).toBe(before);
    });

    it('a chat with its own config uses the page’s engine unless it names one', () => {
        const page = engine();
        const own = engine();
        const config = new AparteConfig();
        undo.push(setupSpeech({ engine: page }));
        expect(engineOf(config)).toBe(page);
        undo.push(setupSpeech({ engine: own }, config));
        expect(engineOf(config)).toBe(own);
        expect(engineOf(aparteGlobalConfig)).toBe(page);
    });

    it('taking back the last one gives the one before it: the voice does not go to the browser’s service instead', () => {
        const home = engine();
        undo.push(setupSpeech({ engine: home }));
        const off = setupSpeech({ engine: engine() });
        off();
        off();
        expect(engineOf(aparteGlobalConfig)).toBe(home);
    });

    it('taking back an engine replaced since leaves the new one', () => {
        const first = setupSpeech({ engine: engine() });
        const second = engine();
        undo.push(setupSpeech({ engine: second }));
        first();
        expect(engineOf(aparteGlobalConfig)).toBe(second);
    });

    it('an engine found missing, or that throws when asked, is not offered', () => {
        const one = engine();
        expect(runsHere(one)).toBe(true);
        retire(one);
        expect(runsHere(one)).toBe(false);
        expect(runsHere({ ...engine(), supported: () => { throw new Error('no window'); } })).toBe(false);
    });
});

describe('the words', () => {
    const languages = Object.entries(locales).filter(([, value]) => typeof (value as { tag?: unknown })?.tag === 'string');

    it('exist in every language the library ships', () => {
        expect(languages.length).toBeGreaterThanOrEqual(9);
        for (const [name, locale] of languages) {
            const config = new AparteConfig();
            config.extendLocale(locale as never);
            for (const key of Object.keys(WORDS) as WordKey[]) {
                expect(word(config, key), `${key} in ${name}`).not.toBe(WORDS[key].en);
            }
        }
    });
});
