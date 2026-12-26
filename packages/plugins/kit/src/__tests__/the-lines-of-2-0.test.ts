/**
 * What an app writes for 2.0 works in 1.x, and changes nothing there: the names are core's own, the call
 * does nothing, the sheet is core's and the skin is empty.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as core from '@aparte/core';
import * as kit from '../index.js';
import * as inTests from '../browser.js';
import * as onAServer from '../index.node.js';

const file = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

describe('@aparte/kit in 1.x', () => {
    it('hands out core\'s own classes: a list made by one is an instance of the other', () => {
        for (const name of ['AparteSelect', 'AparteOption', 'AparteOptgroup', 'AparteProgressSpinner'] as const) {
            expect(kit[name], name).toBe(core[name]);
            expect(inTests[name], name).toBe(core[name]);
        }
        const list: kit.AparteSelect = document.createElement('aparte-select');
        expect(list).toBeInstanceOf(kit.AparteSelect);
    });

    it('setupAparteKit() touches no config, and what it returns may be called', () => {
        const config = new core.AparteConfig();
        let told = 0;
        config.subscribe(() => { told += 1; });
        const undo = kit.setupAparteKit(config);
        undo();
        expect(told).toBe(0);
        expect(kit.setupAparteKit()).toBeTypeOf('function');
    });

    it('has the same call and the same descriptions on a server', () => {
        expect(onAServer.setupAparteKit()).toBeTypeOf('function');
        const values = (module: object): string[] => Object.keys(module).filter((name) => !name.startsWith('Aparte')).sort();
        expect(values(onAServer)).toEqual(values(kit));
        expect(onAServer.selectElement).toBe(kit.selectElement);
    });

    it('its sheet is core\'s, and its skin has no rule', () => {
        const rules = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
        expect(rules(file('../styles/bundle.css'))).toBe("@import '@aparte/core/styles.css';");
        expect(rules(file('../styles/skins/classic.css'))).toBe('');
    });
});
