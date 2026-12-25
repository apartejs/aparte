// @vitest-environment jsdom
/**
 * The DOM-free entry says so when a DOM turns up.
 *
 * `@aparte/core`'s `.` export resolves `node` first, which is what makes an SSR import
 * safe — and what silently breaks every test runner, because a test runner IS Node: it
 * takes the `node` condition, jsdom then supplies `customElements`, and nothing upgrades.
 * `<aparte-chat>` stays a plain `HTMLElement`, every assertion about the element's own
 * properties fails, and no error anywhere names the cause. It cost this repo four
 * wrapper configs aliasing `@aparte/core` at `../../core/src/index.ts` — reaching into
 * another package's source, because there was no supported specifier to point at.
 *
 * There is one now (`@aparte/core/browser`), and `registerAllComponents()` on the node
 * entry names it. A warning rather than a throw: the environment is legal, only
 * surprising, and an SSR pass with a jsdom shim is a real thing.
 *
 * This file runs under jsdom deliberately, and says so in a directive on line 1 even
 * though jsdom is the package default. Vitest reads the FIRST comment of a file for an
 * environment directive, and this docblock originally spelled out the one its sibling
 * `index-node-ssr.test.ts` carries — so vitest read that mention as an instruction, ran
 * this file in Node, and the assertion "a DOM is present" failed against no DOM. The
 * sibling pins the DOM-less branch (a silent no-op); the two together are the contract.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('index.node — registerAllComponents with a DOM present', () => {
    it('warns, and names the entry to point the runner at', async () => {
        expect(typeof customElements).not.toBe('undefined');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const mod = await import('../index.node.js');

        mod.registerAllComponents();

        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0][0]);
        expect(message).toContain('@aparte/core/browser');
        expect(message).toContain('node');
    });

    it('advises the alias the docs give: the bare specifier and `/all`, not a prefix', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const mod = await import('../index.node.js');
        mod.registerAllComponents();
        const message = String(warn.mock.calls[0]?.[0]);
        // A string alias is a prefix: '@aparte/core/icons' would become '@aparte/core/browser/icons'.
        expect(message).toContain("find: /^@aparte\\/core(\\/all)?$/, replacement: '@aparte/core/browser'");
        expect(message).not.toContain("{ '@aparte/core': '@aparte/core/browser' }");
    });

    it('still registers nothing — it reports, it does not define', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const mod = await import('../index.node.js');
        const before = customElements.get('aparte-chat');
        mod.registerAllComponents();
        expect(customElements.get('aparte-chat')).toBe(before);
    });
});

describe('elements.node — a function that defines a tag, with a DOM present', () => {
    it('warns once, and names the entry that defines them', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { defineLauncher, defineAllElements } = await import('../elements.node.js');
        defineLauncher();
        defineAllElements();
        expect(warn).toHaveBeenCalledTimes(1);
        const message = String(warn.mock.calls[0]?.[0]);
        expect(message).toContain('@aparte/core/elements');
        expect(message).toContain("import '@aparte/core/browser'");
        expect(customElements.get('aparte-launcher')).toBeUndefined();
    });
});

describe('the entry the docs alias a test runner to', () => {
    it("is one where a list of conversations draws its rows", async () => {
        const { exports } = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')) as { exports: Record<string, Record<string, string>> };
        const named = exports['./browser']!['@aparte-workspace/source']!.replace('./src/', '../');
        await import(/* @vite-ignore */ named);
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: { id: string; title: string }[] };
        list.conversations = [{ id: 'a', title: 'Lisbon' }, { id: 'b', title: 'Porto' }];
        document.body.append(list);
        await Promise.resolve();
        expect(list.textContent).toContain('Lisbon');
        expect(list.textContent).toContain('Porto');
        list.remove();
    });

    it('once it is loaded, a function of the elements entry has nothing to say', async () => {
        vi.resetModules();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { defineLauncher } = await import('../elements.node.js');
        defineLauncher();
        expect(warn).not.toHaveBeenCalled();
        expect(customElements.get('aparte-launcher')).toBeTypeOf('function');
    });
});
