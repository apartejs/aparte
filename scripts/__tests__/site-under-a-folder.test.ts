/**
 * The docs site can be built for a folder of its domain (`/next/`, `/v1/`), and then nothing on
 * a page may send the reader back to the site at the root by accident.
 *
 * `outsideBase` is the half of `check:doc-links --base` that says so, on the page as built.
 * `moveAddresses` is what makes it true: pages are written for the root, and moved as they are
 * rendered.
 */
import { describe, it, expect } from 'vitest';
import { moveAddresses, moveLinks, moveRoutes, outsideBase, withBase, withoutBase } from '../../apps/docs/src/lib/addresses.mjs';
import { readSite } from '../../apps/docs/src/lib/site.mjs';

const under = (html: string) => outsideBase(html, '/next/');

describe('outsideBase: what a page under a folder still sends to the root', () => {
    it('names a link, a frame, a picture and an icon that leave the folder', () => {
        expect(under(`
            <a class="x" href="/guides/tools/#approval">Tools</a>
            <iframe title="Demo" src="/preview/demo/kit-tag/"></iframe>
            <img src='/cards/items.png' alt="">
            <link rel="icon" href="/favicon.svg" />
        `)).toEqual(['/guides/tools/#approval', '/preview/demo/kit-tag/', '/cards/items.png', '/favicon.svg']);
    });

    it('reads the addresses a script takes from an attribute', () => {
        expect(under('<iframe data-src="/preview/demo/a/?tile"></iframe><option data-link="/changelog/">All</option>'))
            .toEqual(['/preview/demo/a/?tile', '/changelog/']);
    });

    it('reads the full address of the site too: a canonical link, a social picture', () => {
        expect(under('<link rel="canonical" href="https://apartejs.dev/why/"><meta property="og:image" content="https://apartejs.dev/og/why.png">'))
            .toEqual(['https://apartejs.dev/why/', 'https://apartejs.dev/og/why.png']);
    });

    it('accepts what stays in the folder, what leaves the site, and what is relative', () => {
        expect(under(`
            <a href="/next/">Home</a> <a href="/next/guides/tools/">Tools</a>
            <a href="https://apartejs.dev/next/why/">Why</a>
            <a href="https://github.com/apartejs/aparte">Code</a> <a href="//example.com/a">Other</a>
            <a href="#top">Top</a> <img src="data:image/png;base64,AA=="> <a href="./sibling/">Next</a>
        `)).toEqual([]);
    });

    it('for a site on another domain, takes an address left on apartejs.dev for one that leaves', () => {
        const page = '<a href="https://preview.test/next/why/">a</a><a href="https://preview.test/why/">b</a><a href="https://apartejs.dev/next/why/">c</a>';
        expect(outsideBase(page, '/next/', 'https://preview.test')).toEqual(['https://preview.test/why/', 'https://apartejs.dev/next/why/']);
        expect(outsideBase('<a href="/why/">a</a><link rel="canonical" href="https://apartejs.dev/why/">', '/', 'https://preview.test')).toEqual(['https://apartejs.dev/why/']);
    });

    it('does not take a folder that starts with the same letters for the folder', () => {
        expect(under('<a href="/nextra/">x</a>')).toEqual(['/nextra/']);
    });

    it('lets a link marked data-stable go to the root: it is the way back to the stable docs', () => {
        expect(under('<a data-stable href="/guides/tools/">stable</a><a href="/why/" data-stable>w</a>')).toEqual([]);
    });

    it('does not read code shown on the page, a script or a comment as a link', () => {
        expect(under(`
            <pre><code><span class="line">&lt;a href="/pricing"&gt;</span></code></pre>
            <script>const link = '<a href="/x/">x</a>';</script><!-- <a href="/y/">y</a> -->
        `)).toEqual([]);
    });

    it('is not fooled by a ">" inside an attribute', () => {
        expect(under('<a title="a > b" href="/why/">x</a>')).toEqual(['/why/']);
    });
});

describe('withBase and withoutBase: one path, two ways to say it', () => {
    it('puts a path in the folder once, and takes it out', () => {
        expect(withBase('/guides/tools/#a', '/next/')).toBe('/next/guides/tools/#a');
        expect(withBase('/next/guides/tools/', '/next/')).toBe('/next/guides/tools/');
        expect(withBase('/', '/next/')).toBe('/next/');
        expect(withoutBase('/next/guides/tools/', '/next/')).toBe('/guides/tools/');
        expect(withoutBase('/next/', '/next/')).toBe('/');
        expect(withoutBase('/guides/tools/', '/next/')).toBe('/guides/tools/');
    });

    it('changes nothing at the root', () => {
        for (const path of ['/', '/guides/tools/', '/next/']) {
            expect(withBase(path, '/')).toBe(path);
            expect(withoutBase(path, '/')).toBe(path);
        }
    });
});

describe('moveAddresses: a page written for the root, served from a folder', () => {
    const moved = (html: string, site = 'https://apartejs.dev') => moveAddresses(html, { site, base: '/next/' });

    it('moves every address the check reads, and leaves the rest of the page as it was', () => {
        const page = `<!doctype html>
            <link rel="canonical" href="https://apartejs.dev/why/"><meta property="og:image" content="https://apartejs.dev/og/why.png">
            <a class="x" title="a > b" href='/guides/tools/#approval'>Tools</a><iframe data-src="/preview/demo/a/?tile"></iframe>
            <a href="https://github.com/apartejs/aparte">Code</a><a href="#top">Top</a>`;
        const after = moved(page);
        expect(outsideBase(page, '/next/')).toHaveLength(4);
        expect(outsideBase(after, '/next/')).toEqual([]);
        expect(after).toBe(page
            .replace('apartejs.dev/why/', 'apartejs.dev/next/why/')
            .replace('apartejs.dev/og/', 'apartejs.dev/next/og/')
            .replace("'/guides/", "'/next/guides/")
            .replace('"/preview/', '"/next/preview/'));
    });

    it('moves nothing twice: Starlight has already written its own links under the folder', () => {
        const page = '<a href="/next/guides/tools/">Tools</a><link rel="canonical" href="https://apartejs.dev/next/why/">';
        expect(moved(page)).toBe(page);
    });

    it('does not touch code shown on the page, a script, or a link marked data-stable', () => {
        const page = '<pre>&lt;a href="/pricing"&gt;</pre><script src="/next/_astro/a.js">go("/x/")</script><a data-stable href="/why/">stable</a>';
        expect(moved(page)).toBe(page);
    });

    it('moves the address of a script without reading the script', () => {
        expect(moved('<script type="module" src="/a.js">const h = \'<a href="/x/">\';</script>'))
            .toBe('<script type="module" src="/next/a.js">const h = \'<a href="/x/">\';</script>');
    });

    it('says the domain the site is built for in the full addresses', () => {
        expect(moved('<link rel="canonical" href="https://apartejs.dev/why/">', 'https://preview.test'))
            .toBe('<link rel="canonical" href="https://preview.test/next/why/">');
        // Astro.site, joined with a path from the root, is the same promise.
        expect(moved('<meta property="og:image" content="https://preview.test/og/why.png">', 'https://preview.test'))
            .toBe('<meta property="og:image" content="https://preview.test/next/og/why.png">');
    });
});

describe('moveLinks: the same pages as markdown, for an agent', () => {
    const moved = (text: string) => moveLinks(text, { site: 'https://apartejs.dev', base: '/v1/' });

    it('moves the target of a link, relative or full, once', () => {
        expect(moved('See [Tools](/guides/tools/#a) and [Why](https://apartejs.dev/why/index.md), not [npm](https://npmjs.com/x).'))
            .toBe('See [Tools](/v1/guides/tools/#a) and [Why](https://apartejs.dev/v1/why/index.md), not [npm](https://npmjs.com/x).');
        expect(moved('[a](/v1/x/) [b](https://apartejs.dev/v1/_llms-txt/x.txt)')).toBe('[a](/v1/x/) [b](https://apartejs.dev/v1/_llms-txt/x.txt)');
    });

    it('leaves the code a page shows, and still moves a link whose text is code', () => {
        const page = 'See [`setX()`](/reference/).\n\n```md\n[report.pdf](/files/12)\n```\n\n  ~~~\n  [a](/b/)\n  ~~~\nWrite `[a](/b/)`, then [Why](/why/).';
        expect(moved(page)).toBe(page.replace('(/reference/)', '(/v1/reference/)').replace('(/why/)', '(/v1/why/)'));
    });

    it('leaves a path that is not a link: an endpoint, a file', () => {
        expect(moved("fetch('/api/chat') and `/etc/hosts` (/api/chat)")).toBe("fetch('/api/chat') and `/etc/hosts` (/api/chat)");
    });
});

describe('moveRoutes: a sentence that names pages by their path', () => {
    it('moves the paths of pages, and no other word', () => {
        expect(moveRoutes('Loquix: /compare/. Tools (guide: /guides/tools/#approval) under /kit/ and `@aparte/core` or/and /api/chat', '/v1/'))
            .toBe('Loquix: /v1/compare/. Tools (guide: /v1/guides/tools/#approval) under /v1/kit/ and `@aparte/core` or/and /api/chat');
        expect(moveRoutes('under /v1/kit/', '/v1/')).toBe('under /v1/kit/');
    });
});

describe('readSite: the settings a build reads', () => {
    it('is the site at the root of its domain when nothing is set', () => {
        const root = { site: 'https://apartejs.dev', base: '/' };
        expect(readSite({})).toMatchObject(root);
        // What a Docker ARG left empty passes on.
        expect(readSite({ DOCS_SITE: '', DOCS_BASE: '' })).toMatchObject(root);
    });

    it('reads a folder and a domain', () => {
        expect(readSite({ DOCS_BASE: '/next/', DOCS_SITE: 'https://preview.test/' })).toMatchObject({ site: 'https://preview.test', base: '/next/' });
    });

    it('refuses a folder without both slashes: Git Bash rewrites "/next/" into a Windows path', () => {
        for (const DOCS_BASE of ['next', '/next', 'next/', 'C:/Program Files/Git/next/', '/a b/', '//']) {
            expect(() => readSite({ DOCS_BASE }), DOCS_BASE).toThrow(/DOCS_BASE/);
        }
    });

    it('refuses a domain that is not one', () => {
        for (const DOCS_SITE of ['apartejs.dev', 'https://apartejs.dev/next/']) {
            expect(() => readSite({ DOCS_SITE }), DOCS_SITE).toThrow(/DOCS_SITE/);
        }
    });
});
