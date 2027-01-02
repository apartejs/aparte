/**
 * The microphone is a button of the chat's kit: the browser's, aparté's own look, or an app's library. What it
 * is doing changes its words and its icon, and the bars of a voice are an icon like any other.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aparteGlobalConfig, type AparteKit } from '@aparte/core';
import { libraryKit } from '../../../../core/src/__tests__/library-kit.js';
import { byName, namesOf, nothingLeft } from '../../../../core/src/__tests__/role-hooks.js';
import { mountedRoles } from '../../../../core/src/kit.js';
import { aparteKit } from '../../../../../packages/plugins/kit/src/kit.js';
import '../aparte-dictation.js';
import { setupSpeech } from '../setup.js';

const KITS: Record<string, () => AparteKit | null> = { 'the browser\'s button': () => null, 'aparté\'s look': () => aparteKit, 'a library': () => libraryKit() };
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

let say: (text: string) => void;
let loud: (level: number) => void;
let takeBack: () => void;
beforeEach(() => {
    takeBack = setupSpeech({ engine: {
        supported: () => true,
        start: async ({ onLevel }) => {
            loud = onLevel;
            const ended = new Promise<string>((resolve) => { say = resolve; });
            return { ended, finish: () => {} };
        },
    } });
});
afterEach(() => {
    document.body.replaceChildren();
    takeBack();
    aparteGlobalConfig.reset();
    aparteGlobalConfig.setKit(aparteKit); // a reset keeps the kit
});

const mount = (): HTMLElement => {
    document.body.innerHTML = '<div data-aparte-chat id="chat"><aparte-composer target="chat"><div class="aparte-composer-shell"><aparte-composer-input></aparte-composer-input><aparte-dictation></aparte-dictation></div></aparte-composer></div>';
    return document.querySelector('aparte-dictation')!;
};

describe.each(Object.entries(KITS))('the microphone drawn by %s', (_name, kit) => {
    it('says that it is busy while it starts and while it transcribes, around the button and not around what it announces', async () => {
        aparteGlobalConfig.setKit(kit());
        const mic = mount();
        const busy = (): boolean => byName(mic, 'button', /./).closest('[aria-busy="true"]') !== null;
        const quiet = (): boolean => mic.querySelector('[role="status"]')!.closest('[aria-busy="true"]') === null;
        expect(busy()).toBe(false);
        byName(mic, 'button', /./).click();
        expect([busy(), quiet()]).toEqual([true, true]);
        await turn();
        expect(busy(), 'it listens').toBe(false);
        byName(mic, 'button', /./).click();
        expect([busy(), quiet()]).toEqual([true, true]);
        say('hello');
        await turn();
        expect(busy()).toBe(false);
    });

    it('says what a press does, and listens with bars that follow the voice', async () => {
        aparteGlobalConfig.setKit(kit());
        const mic = mount();
        expect(namesOf(mic, 'button')).toEqual(['Dictate']);
        byName(mic, 'button', 'Dictate').click();
        await turn();
        const stop = byName(mic, 'button', 'Stop dictation');
        // The library of these tests draws no icon at all.
        const bars = mic.querySelector('.aparte-dictation-bars');
        expect(bars !== null && stop.contains(bars)).toBe(_name !== 'a library');
        loud(0.5);
        expect(mic.style.getPropertyValue('--_level')).toBe('0.50');
        expect(mic.querySelector('.aparte-dictation-bars'), 'a measure draws nothing again').toBe(bars);
        stop.click();
        say('hello');
        await turn();
        expect(namesOf(mic, 'button')).toEqual(['Dictate']);
        expect(mic.querySelector('.aparte-dictation-bars')).toBeNull();
        nothingLeft();
    });

    it('goes with the element, and comes back with it', async () => {
        aparteGlobalConfig.setKit(kit());
        const mic = mount(), place = mic.parentElement!, before = mountedRoles().live;
        mic.remove();
        await turn();
        expect(mountedRoles().live).toBe(before - 1);
        place.append(mic);
        expect(byName(mic, 'button', 'Dictate')).toBeTruthy();
    });
});
