/**
 * The docs site can be built for a folder of its domain (`/next/`, `/v1/`), and then nothing on
 * a page may send the reader back to the site at the root by accident.
 *
 * `outsideBase` is the half of `check:doc-links --base` that says so, on the page as built.
 */
import { describe, it, expect } from 'vitest';
import { outsideBase } from '../../apps/docs/src/lib/addresses.mjs';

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
