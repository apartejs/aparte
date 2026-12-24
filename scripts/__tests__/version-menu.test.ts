// @vitest-environment jsdom
/**
 * The version chip of the docs' header becomes a menu once the domain serves two versions of the
 * site. The list lives at the root of the domain (`/versions.json`), because an archive built
 * years ago must still name the versions that came after it.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableLink, versionMenu } from '../../apps/docs/src/lib/version-menu';

const TWO = [{ label: '2.x', base: '/' }, { label: '1.x', base: '/v1/' }];

/** A domain that serves `versions` and the pages of `exist`. */
function serve(versions: unknown, exist: string[] = []) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: string, init?: { method?: string }) => {
        const path = new URL(input, location.href).pathname;
        if (init?.method === 'HEAD') asked.push(path);
        if (path === '/versions.json') return versions === undefined ? new Response('', { status: 404 }) : new Response(JSON.stringify(versions));
        return new Response(null, { status: exist.includes(path) ? 200 : 404 });
    });
    return asked;
}

const chip = () => document.querySelector<HTMLAnchorElement>('.site-version')!;
const links = () => [...document.querySelectorAll<HTMLAnchorElement>('.site-versions__list a')].map((a) => [a.textContent, a.getAttribute('href')]);
async function open() {
    const menu = document.querySelector<HTMLDetailsElement>('details.site-versions')!;
    menu.open = true;
    menu.dispatchEvent(new Event('toggle'));
    await vi.waitFor(() => expect(menu.dataset.checked).toBe(''));
    return menu;
}

describe('versionMenu', () => {
    beforeEach(() => {
        history.replaceState(null, '', '/guides/tools/#approval');
        document.body.innerHTML = '<a class="aparte-badge site-version" href="/changelog/version/2-0-0/" title="What changed in 2.0.0">v2.0.0</a><p>page</p>';
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    it('leaves the chip alone with one version, or when the list cannot be read', async () => {
        const before = document.body.innerHTML;
        for (const versions of [[{ label: '1.x', base: '/' }], undefined, 'nonsense', []]) {
            serve(versions);
            await versionMenu(chip(), '/');
            expect(document.body.innerHTML).toBe(before);
        }
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
        await versionMenu(chip(), '/');
        expect(document.body.innerHTML).toBe(before);
    });

    it('lists each version at the page being read, then the release notes the chip opened', async () => {
        serve(TWO, ['/v1/guides/tools/']);
        await versionMenu(chip(), '/');
        expect(document.querySelector('summary')?.textContent).toBe('v2.0.0');
        expect(links()).toEqual([['2.x', '/guides/tools/'], ['1.x', '/v1/guides/tools/'], ['What changed in 2.0.0', '/changelog/version/2-0-0/']]);
        expect(document.querySelector('[aria-current]')?.textContent).toBe('2.x');
    });

    it('starts from the folder the page is served from', async () => {
        history.replaceState(null, '', '/v1/guides/tools/');
        serve(TWO, ['/guides/tools/']);
        await versionMenu(chip(), '/v1/');
        expect(links().slice(0, 2)).toEqual([['2.x', '/guides/tools/'], ['1.x', '/v1/guides/tools/']]);
        expect(document.querySelector('[aria-current]')?.textContent).toBe('1.x');
    });

    it('sends to the home of a version that has no such page, and asks only once the menu opens', async () => {
        const asked = serve(TWO, []);
        await versionMenu(chip(), '/');
        expect(asked).toEqual([]);
        await open();
        // Never the version being read: its page is this one.
        expect(asked).toEqual(['/v1/guides/tools/']);
        expect(links().slice(0, 2)).toEqual([['2.x', '/guides/tools/'], ['1.x', '/v1/']]);
    });

    it('closes on Escape and on a click elsewhere, and stays open on a click inside', async () => {
        serve(TWO, ['/v1/guides/tools/']);
        await versionMenu(chip(), '/');
        const menu = await open();
        menu.querySelector('summary')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        menu.open = true;
        document.querySelector('p')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(menu.open).toBe(false);
        menu.open = true;
        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(menu.open).toBe(false);
        expect(document.activeElement).toBe(menu.querySelector('summary'));
    });

    it('runs from its own text, as the page carries it', async () => {
        serve(TWO, []);
        await new Function('chip', 'base', `return (${versionMenu.toString()})(chip, base)`)(chip(), '/');
        expect(links()).toHaveLength(3);
    });
});

describe('stableLink: the banner of a site that is not the stable one', () => {
    const banner = () => {
        document.body.innerHTML = '<p>Docs of 1.x. <a href="/guides/gone/" data-stable data-home="Open the current docs">Read this page for the current version</a></p>';
        return document.querySelector('a')!;
    };
    afterEach(() => { vi.unstubAllGlobals(); });

    it('leads to the same page when the stable site has it', async () => {
        serve([], ['/guides/gone/']);
        const link = banner();
        await stableLink(link);
        expect([link.getAttribute('href'), link.textContent]).toEqual(['/guides/gone/', 'Read this page for the current version']);
    });

    it('leads to its home, and says so, when it has no such page', async () => {
        serve([]);
        const link = banner();
        await stableLink(link);
        expect([link.getAttribute('href'), link.textContent]).toEqual(['/', 'Open the current docs']);
    });

    it('stays as it is when nobody answers', async () => {
        vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
        const link = banner();
        await stableLink(link);
        expect(link.getAttribute('href')).toBe('/guides/gone/');
    });
});

describe('versions.json', () => {
    it('lists folders with both their slashes, the site at the root among them', () => {
        const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps/docs/public/versions.json');
        const versions = JSON.parse(readFileSync(file, 'utf8')) as { label: string; base: string }[];
        expect(versions.map((v) => v.base)).toContain('/');
        for (const { label, base } of versions) {
            expect(label).toMatch(/\S/);
            expect(base).toMatch(/^\/(?:[\w.-]+\/)*$/);
        }
    });
});
