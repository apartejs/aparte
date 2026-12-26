/**
 * A docs site that is not the current one says so: the next version's, and the previous major's
 * once it is archived. No search engine lists it, no visit is counted on it, and in the archive
 * a command the reader copies installs the version the page describes.
 */
import { describe, it, expect } from 'vitest';
import { hideFromSearch } from '../../apps/docs/src/lib/addresses.mjs';
import { channelBanner, withBanner } from '../../apps/docs/src/lib/channel-banner';
import { installCommands, pinInstalls, rehypeInstalls, textOf, unpinnedInstalls } from '../../apps/docs/src/lib/installs.mjs';
import { readSite } from '../../apps/docs/src/lib/site.mjs';

describe('readSite: the channel', () => {
    it('is the stable site unless it says otherwise', () => {
        expect(readSite({}).channel).toBe('stable');
        expect(readSite({ DOCS_CHANNEL: '' }).channel).toBe('stable');
        expect(readSite({ DOCS_BASE: '/next/' }).channel).toBe('stable');
        expect(readSite({ DOCS_CHANNEL: 'next' }).channel).toBe('next');
        expect(readSite({ DOCS_CHANNEL: 'archive' }).channel).toBe('archive');
    });

    it('refuses a word it does not know, rather than build the stable site', () => {
        expect(() => readSite({ DOCS_CHANNEL: 'archived' })).toThrow(/DOCS_CHANNEL/);
    });
});

describe('hideFromSearch', () => {
    const NOINDEX = '<meta name="robots" content="noindex, follow">';

    it('asks not to be listed, once, at the top of the head', () => {
        expect(hideFromSearch('<!doctype html><html><head><title>a</title></head></html>'))
            .toBe(`<!doctype html><html><head>${NOINDEX}<title>a</title></head></html>`);
        expect(hideFromSearch('<head data-x="1">\n<title>a</title>')).toBe(`<head data-x="1">${NOINDEX}\n<title>a</title>`);
    });

    it('keeps what a page already says: a demo frame, a page that moved', () => {
        const frame = '<head><meta name="robots" content="noindex, nofollow" /></head>';
        expect(hideFromSearch(frame)).toBe(frame);
    });

    it('is not taken in by a page that talks about it, or that says index', () => {
        expect(hideFromSearch('<head></head><pre>&lt;meta name="robots" content="noindex"&gt;</pre>')).toContain(`<head>${NOINDEX}`);
        expect(hideFromSearch('<head><meta name="robots" content="index"></head>')).toContain(NOINDEX);
        expect(hideFromSearch('<header>x</header><head></head>')).toBe(`<header>x</header><head>${NOINDEX}</head>`);
    });
});

describe('channelBanner: the line above a site that is not the stable one', () => {
    const banner = (over = {}) => channelBanner({ path: '/guides/tools/', channel: 'archive', version: '1.22.3', site: 'https://apartejs.dev', ...over });
    const link = (html: string) => /<a href="([^"]*)" data-stable/.exec(html)?.[1];

    it('says which version this is, and leads to the same page of the stable site', () => {
        expect(banner()).toContain('the docs of aparté 1.22.3');
        expect(link(banner())).toBe('/guides/tools/');
        expect(banner({ channel: 'next' })).toContain('not released yet');
        expect(link(banner({ channel: 'next' }))).toBe('/guides/tools/');
    });

    it('leads home from the 404 page, which answers for every address that does not exist', () => {
        expect(link(banner({ path: '/404/' }))).toBe('/');
        expect(link(banner({ path: '/404.html' }))).toBe('/');
    });

    it('leads to apartejs.dev from a site built for another domain', () => {
        expect(link(banner({ site: 'https://preview.test' }))).toBe('https://apartejs.dev/guides/tools/');
    });

    it('stands before the header of the page, whatever draws it, and not in a page without one', () => {
        const page = '<html><head><title>a</title></head><body>{}<div class="frame">\n    <header class="x">h</header><article><header>later</header></article></div></body></html>';
        expect(withBanner(page.replace('{}', ''), '<p>B</p>')).toBe(page.replace('{}', '').replace('<header class="x">', '<p>B</p><header class="x">'));
        const frame = '<html><head></head><body><aparte-chat></aparte-chat><pre>&lt;header&gt;</pre></body></html>';
        expect(withBanner(frame, '<p>B</p>')).toBe(frame);
    });
});

describe('pinInstalls: a command of the archive installs the archived major', () => {
    const packages = [
        { name: '@aparte/core', version: '1.22.3' },
        { name: '@aparte/react', version: '1.22.3' },
        { name: '@aparte/plugin-marked', version: '1.22.3' },
        { name: '@aparte/docs-mcp', version: '1.22.3' },
        { name: '@aparte/react-native', version: '0.4.1' },
    ];
    const pin = (code: string) => pinInstalls(code, packages);

    it('numbers each package of the library, for every package manager', () => {
        expect(pin('npm install @aparte/core @aparte/plugin-marked marked')).toBe('npm install @aparte/core@1 @aparte/plugin-marked@1 marked');
        expect(pin('npm i @aparte/core')).toBe('npm i @aparte/core@1');
        expect(pin('npm i -D @aparte/core')).toBe('npm i -D @aparte/core@1');
        expect(pin('pnpm add @aparte/core\nyarn add @aparte/react\nbun add @aparte/core')).toBe('pnpm add @aparte/core@1\nyarn add @aparte/react@1\nbun add @aparte/core@1');
        expect(pin('claude mcp add docs -- npx -y @aparte/docs-mcp')).toBe('claude mcp add docs -- npx -y @aparte/docs-mcp@1');
        expect(pin('{ "command": "npx", "args": ["-y", "@aparte/docs-mcp"] }')).toBe('{ "command": "npx", "args": ["-y", "@aparte/docs-mcp@1"] }');
    });

    it('takes the number from the package itself: one may be on a line of its own', () => {
        expect(pin('npm install @aparte/core @aparte/react-native')).toBe('npm install @aparte/core@1 @aparte/react-native@0');
    });

    it('reaches a command written inside a sentence, and no other code', () => {
        const code = (value: string) => ({ type: 'element', tagName: 'code', children: [{ type: 'text', value }] });
        const tree = { type: 'root', children: [{ type: 'element', tagName: 'p', children: [code('npx -y @aparte/docs-mcp'), code('@aparte/core')] }] };
        rehypeInstalls(packages)()(tree);
        expect(tree.children[0]!.children).toEqual([code('npx -y @aparte/docs-mcp@1'), code('@aparte/core')]);
    });

    it('follows a command over its lines, and stops with it', () => {
        expect(pin("npm install @aparte/core \\\n  @aparte/react\nimport x from '@aparte/core';"))
            .toBe("npm install @aparte/core@1 \\\n  @aparte/react@1\nimport x from '@aparte/core';");
    });

    it('leaves a number already written, a package of another line, and an import', () => {
        for (const code of [
            'npm install @aparte/core@^1 @aparte/react@1.21.0',
            'npm install @aparte/titler-latin @aparte/core-extras',
            "import '@aparte/core/styles.css';\nimport { AparteChat } from '@aparte/react';",
        ]) expect(pin(code)).toBe(code);
    });

    it('is found on a page as built: the language of the block stands right before the command', () => {
        const block = (code: string) => `<div class="aparte-code-header"><span class="aparte-code-language">bash</span><button><svg><path d=""/></svg></button></div>`
            + `<div><pre><code><span class="line"><span>npm</span><span> install</span><span> ${code}</span></span></code></pre></div>`;
        expect(textOf(block('@aparte/core'))).not.toMatch(/\wnpm/);
        expect(unpinnedInstalls(textOf(block('@aparte/core')), packages)).toEqual(['npm install @aparte/core']);
        expect(installCommands(textOf(block('@aparte/core@1') + block('marked')), packages)).toEqual(['npm install @aparte/core@1']);
        expect(textOf('<p>say &quot;hi&quot; &amp; <em>go</em></p><script>x</script>').trim()).toBe('say "hi" & go');
    });

    it('is what unpinnedInstalls looks for on a built page', () => {
        expect(unpinnedInstalls('npm install @aparte/core marked\nnpm i @aparte/react@1', packages)).toEqual(['npm install @aparte/core marked']);
        expect(unpinnedInstalls(pin('npm install @aparte/core\nnpx @aparte/docs-mcp'), packages)).toEqual([]);
    });
});
