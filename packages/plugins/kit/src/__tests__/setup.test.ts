/** `setupAparteKit()`: what makes the chat aparté's, and nothing before it is called. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig, aparteGlobalConfig } from '@aparte/core/headless';
import * as kit from '../index.js';

const TAGS = ['aparte-select', 'aparte-option', 'aparte-optgroup', 'aparte-progress-spinner'];

afterEach(() => { aparteGlobalConfig.setKit(undefined); });

describe('setupAparteKit', () => {
    it('importing the package defines nothing and sets no kit', () => {
        expect(TAGS.filter((tag) => customElements.get(tag))).toEqual([]);
        expect(aparteGlobalConfig.getKit()).toBeUndefined();
    });

    it('defines the list and the spinner, and gives the page our kit; what it returns takes it back', () => {
        const undo = kit.setupAparteKit();
        expect(TAGS.map((tag) => customElements.get(tag))).toEqual([kit.AparteSelect, kit.AparteOption, kit.AparteOptgroup, kit.AparteProgressSpinner]);
        expect(aparteGlobalConfig.getKit()).toBe(kit.aparteKit);
        undo();
        expect(aparteGlobalConfig.getKit()).toBeUndefined();
    });

    it('called twice, or beside another copy of itself, is fine', () => {
        const define = vi.spyOn(customElements, 'define');
        kit.setupAparteKit();
        kit.setupAparteKit();
        expect(define).not.toHaveBeenCalled();
        define.mockRestore();
    });

    it('with a chat\'s own config, changes that chat alone', () => {
        const own = new AparteConfig();
        const undo = kit.setupAparteKit(own);
        expect([own.getKit(), aparteGlobalConfig.getKit()]).toEqual([kit.aparteKit, undefined]);
        undo();
        expect(own.getKit()).toBeUndefined();
    });

    it('taking it back leaves a kit that was set since', () => {
        const undo = kit.setupAparteKit();
        aparteGlobalConfig.setKit(null);
        undo();
        expect(aparteGlobalConfig.getKit()).toBeNull();
    });

    it('describes each element for a framework, without defining it', () => {
        expect([kit.selectElement, kit.optionElement, kit.optgroupElement, kit.progressSpinnerElement].map((spec) => spec.tag)).toEqual(TAGS);
    });
});
