/**
 * `@aparte/kit` describes four elements of core by hand in 1.x, where the elements and their manifest are core's.
 * Each description says what the generator would.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { optgroupElement, optionElement, progressSpinnerElement, selectElement } from '../../packages/plugins/kit/src/element-specs.js';
import { elementSpecs, readNativeEventNames } from '../gen-element-bindings.mjs';
import config from '../../packages/core/element-bindings.config.mjs';

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../../packages/core/dist/custom-elements.json', import.meta.url)), 'utf8'));
const TAGS = ['aparte-optgroup', 'aparte-option', 'aparte-progress-spinner', 'aparte-select'];

describe('the descriptions of @aparte/kit', () => {
    it('say of each element what core\'s manifest says', () => {
        const declared = manifest.modules.flatMap((module: { declarations?: { customElement?: boolean; tagName?: string }[] }) => module.declarations ?? [])
            .filter((one: { customElement?: boolean; tagName?: string }) => one.customElement && TAGS.includes(one.tagName!));
        const types = new Set(['AparteOptgroupToggleEventDetail', 'AparteSelectChangeDetail']);
        const generated = elementSpecs(declared, config, { native: readNativeEventNames(), sources: [{ from: '@aparte/core', exported: types }] });
        const written = [optgroupElement, optionElement, progressSpinnerElement, selectElement];
        expect(written.map((spec) => ({ ...spec }))).toEqual(TAGS.map((tag) => {
            const { attributes, initial, properties, events } = generated.find((one: { tag: string }) => one.tag === tag);
            return { tag, attributes, properties: properties.map((one: { name: string }) => one.name), events: events.map((one: { type: string; name: string }) => [one.type, one.name]), initial };
        }));
    });
});
